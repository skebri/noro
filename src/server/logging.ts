/**
 * Structured logging with PII redaction.
 *
 * One line of JSON per event, to stdout. Vercel captures stdout and stderr and
 * nothing else, so anything that is not on one of those streams is lost — and a
 * multi-line log entry is parsed as several unrelated entries, which is why errors
 * are serialised rather than thrown at `console.error` as objects.
 *
 * **Redaction is the point of this module.** Orders carry a name, phone, street
 * address and email; logging a cart or an order payload wholesale would copy all of
 * it into a third-party log store, which is a GDPR problem no retention policy
 * fixes. So the deny-list below runs over every value before it is written, and it
 * runs recursively — `{order: {customer: {email}}}` is redacted just as
 * `{email}` is. The cost is that redaction is unconditional: there is no
 * `logger.info(payload, {raw: true})` escape hatch, deliberately, because that flag
 * is exactly what gets used at 2am while debugging and then committed.
 *
 * Deliberately does **not** import `./env`. That module imports `server-only`,
 * which throws outside a React Server Component graph, and this module has to work
 * in `src/proxy.ts` and in scripts as well. It reads `LOG_LEVEL` straight from the
 * environment for the same reason; an unrecognised value degrades to `info` instead
 * of failing a request.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = {debug: 10, info: 20, warn: 30, error: 40};

export const REDACTED = '[redacted]';

/**
 * Keys whose values are never logged, matched case-insensitively against the key
 * with `_`, `-` and spaces removed — so `first_name`, `firstName` and `FIRST-NAME`
 * are one entry.
 *
 * Two categories, both non-negotiable. Personal data, because it is the customer's
 * and not ours to copy into a log store. Credentials, because a log line is the most
 * common way a secret escapes: it survives in log retention long after a rotation.
 */
const DENY_KEYS: readonly string[] = [
	// Personal data
	'email',
	'emailaddress',
	'phone',
	'phonenumber',
	'tel',
	'mobile',
	'name',
	'firstname',
	'lastname',
	'fullname',
	'customername',
	'address',
	'address1',
	'address2',
	'street',
	'streetaddress',
	'city',
	'zip',
	'zipcode',
	'postalcode',
	'postcode',
	'note',
	'notes',
	'comment',
	'ip',
	'ipaddress',
	'useragent',
	'dateofbirth',
	'dob',
	// Payment instruments. Never present in our own payloads — the PSP holds them —
	// but a webhook body can carry them and webhook bodies get logged while debugging.
	'card',
	'cardnumber',
	'pan',
	'cvv',
	'cvc',
	'expiry',
	'iban',
	// CorvusPay. The approval code and RRN identify a transaction to the acquirer, the
	// masked PAN is still card data, `account_id` charges a card without its holder, and
	// `hash`/`secretkey`/`storeid` are the merchant's credentials and identity.
	'approvalcode',
	'accountid',
	'subscriptionexpdate',
	'referencenumber',
	'rrn',
	'carddetails',
	'maskedcard',
	'cardholdername',
	'cardholdersurname',
	'cardholderemail',
	'hash',
	'secretkey',
	'storeid',
	'certpem',
	'keypem',
	'passphrase',
	'formfields',
	// Credentials
	'password',
	'secret',
	'token',
	'accesstoken',
	'refreshtoken',
	'apikey',
	'authorization',
	'cookie',
	'setcookie',
	'sessionid',
	'clientsecret',
	'privatekey',
	'signature',
	'dsn',
	'connectionstring',
	'databaseurl',
];

const denySet = new Set(DENY_KEYS);

/** Anything shaped like an email, wherever it appears — including inside a free-text string. */
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.-]+/g;

/**
 * A run of digits with optional separators and a leading `+`, which is then redacted
 * only if it carries at least `MIN_REDACTED_DIGITS` actual digits.
 *
 * The threshold does the real work. Phone numbers are 9–15 digits and card numbers
 * 13–19, while the things worth keeping are shorter: an order total in minor units, a
 * postal code, an HTTP status, a quantity. Nine also clears `2026-08-14`, which has
 * eight — a lower threshold silently redacts every date in every message, which is
 * the kind of over-redaction that gets the whole module switched off.
 */
const NUMBER_RUN_PATTERN = /\+?\d[\d\s().-]*\d/g;
const MIN_REDACTED_DIGITS = 9;

/** Beyond this, a value is a payload dump rather than a log field. */
const MAX_STRING_LENGTH = 512;
/** Stacks are the exception: 512 characters is about four frames. */
const MAX_STACK_LENGTH = 2048;
const MAX_DEPTH = 6;
const MAX_ARRAY_ITEMS = 20;

function normalizeKey(key: string): string {
	return key.toLowerCase().replace(/[_\-\s]/g, '');
}

function isDeniedKey(key: string): boolean {
	const normalized = normalizeKey(key);
	if (denySet.has(normalized)) return true;
	// Catches `customer_email`, `shippingAddress1`, `billing_phone` and the like
	// without needing every prefix enumerated. `name` is excluded from the suffix
	// check because it would swallow `hostname`, `eventName` and `variantName`.
	return ['email', 'phone', 'password', 'secret', 'token', 'apikey', 'address'].some(
		suffix => normalized.endsWith(suffix) && normalized !== suffix,
	);
}

function countDigits(value: string): number {
	let digits = 0;
	for (const char of value) {
		if (char >= '0' && char <= '9') digits += 1;
	}
	return digits;
}

function redactString(value: string, maxLength = MAX_STRING_LENGTH): string {
	const scrubbed = value
		.replace(EMAIL_PATTERN, REDACTED)
		.replace(NUMBER_RUN_PATTERN, run => (countDigits(run) >= MIN_REDACTED_DIGITS ? REDACTED : run));

	return scrubbed.length > maxLength ? `${scrubbed.slice(0, maxLength)}…[truncated]` : scrubbed;
}

/**
 * Recursively copies a value, redacting as it goes.
 *
 * Tracks visited objects so a circular structure — a Drizzle row with a relation
 * back to its parent, for instance — cannot hang the logger.
 */
export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
	if (value === null || value === undefined) return value;

	if (typeof value === 'string') return redactString(value);
	if (typeof value === 'number' || typeof value === 'boolean') return value;
	if (typeof value === 'bigint') return value.toString();
	if (typeof value === 'function' || typeof value === 'symbol') return undefined;

	if (value instanceof Date) return value.toISOString();

	if (value instanceof Error) {
		return {
			name: value.name,
			message: redactString(value.message),
			// A stack frame is a file path, not personal data, but it can be long.
			stack: value.stack ? redactString(value.stack, MAX_STACK_LENGTH) : undefined,
			cause: value.cause ? redact(value.cause, depth + 1, seen) : undefined,
		};
	}

	if (depth >= MAX_DEPTH) return '[depth limit]';

	if (typeof value === 'object') {
		if (seen.has(value)) return '[circular]';
		seen.add(value);

		if (Array.isArray(value)) {
			const items = value.slice(0, MAX_ARRAY_ITEMS).map(item => redact(item, depth + 1, seen));
			if (value.length > MAX_ARRAY_ITEMS) items.push(`[+${value.length - MAX_ARRAY_ITEMS} more]`);
			return items;
		}

		// Headers, Map and URLSearchParams are common log subjects and none of them
		// survive JSON.stringify as anything but `{}`.
		if (value instanceof Map || value instanceof Headers || value instanceof URLSearchParams) {
			const out: Record<string, unknown> = {};
			for (const [k, v] of value.entries()) {
				out[k] = isDeniedKey(String(k)) ? REDACTED : redact(v, depth + 1, seen);
			}
			return out;
		}

		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			out[k] = isDeniedKey(k) ? REDACTED : redact(v, depth + 1, seen);
		}
		return out;
	}

	return String(value);
}

function configuredLevel(): LogLevel {
	const raw = process.env.LOG_LEVEL?.toLowerCase();
	if (raw && raw in LEVEL_ORDER) return raw as LogLevel;
	return process.env.NODE_ENV === 'production' ? 'info' : 'debug';
}

/** Fields attached to every line a child logger writes. */
export type LogContext = {
	/** Correlation id, from the `x-request-id` header the proxy sets. */
	requestId?: string;
	market?: string;
	country?: string;
	locale?: string;
	/** Subsystem, e.g. `crm`, `outbox`, `checkout`. */
	scope?: string;
	[key: string]: unknown;
};

export type Logger = {
	debug(message: string, fields?: Record<string, unknown>): void;
	info(message: string, fields?: Record<string, unknown>): void;
	warn(message: string, fields?: Record<string, unknown>): void;
	error(message: string, fields?: Record<string, unknown>): void;
	/** Returns a logger that adds `context` to every line. */
	child(context: LogContext): Logger;
};

function write(level: LogLevel, context: LogContext, message: string, fields?: Record<string, unknown>): void {
	if (LEVEL_ORDER[level] < LEVEL_ORDER[configuredLevel()]) return;

	const entry = {
		level,
		time: new Date().toISOString(),
		msg: redactString(message),
		...(redact(context) as Record<string, unknown>),
		...(fields ? (redact(fields) as Record<string, unknown>) : {}),
	};

	let line: string;
	try {
		line = JSON.stringify(entry);
	} catch {
		// `redact` already handles cycles, so reaching here means a getter threw.
		// Losing the fields is acceptable; losing the event is not.
		line = JSON.stringify({level, time: entry.time, msg: entry.msg, serialisationFailed: true});
	}

	if (level === 'error') console.error(line);
	else if (level === 'warn') console.warn(line);
	// eslint-disable-next-line no-console -- this module is the one place stdout is the intended destination
	else console.log(line);
}

function createLogger(context: LogContext): Logger {
	return {
		debug: (message, fields) => write('debug', context, message, fields),
		info: (message, fields) => write('info', context, message, fields),
		warn: (message, fields) => write('warn', context, message, fields),
		error: (message, fields) => write('error', context, message, fields),
		child: extra => createLogger({...context, ...extra}),
	};
}

export const logger = createLogger({});
