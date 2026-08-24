// SSR A/B dodela za LP-ove sa aktivnim testom (CRM resolve vraća `ab` blok na
// RODITELJSKOM LP-u). Sve se dešava u getServerSideProps — bez client-side
// treperenja: cookie se čita iz req headera, dodela je sticky 30 dana, a
// ?ab=a|b forsira varijantu (i prepisuje cookie) za ručne provere.
import {type IncomingMessage, type ServerResponse} from 'http';

export type AbBlock = {enabled: boolean; split: number; variant_slug: string};

const COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30 dana

export function abCookieName(parentSlug: string): string {
	return `noro_ab_${parentSlug}`;
}

function readCookie(req: IncomingMessage, name: string): string | null {
	const header = req.headers.cookie || '';
	for (const part of header.split(';')) {
		const eq = part.indexOf('=');
		if (eq === -1) continue;
		if (part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
	}
	return null;
}

function appendSetCookie(res: ServerResponse, name: string, value: string) {
	const cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax`;
	const prev = res.getHeader('Set-Cookie');
	const list = Array.isArray(prev) ? prev.map(String) : prev ? [String(prev)] : [];
	res.setHeader('Set-Cookie', [...list, cookie]);
}

// Odlučuje koji slug se renderuje na roditeljskom URL-u (URL se NE menja).
// Redosled: ?ab=a|b override (uvek setuje cookie) → postojeći cookie (sticky,
// bez novog Set-Cookie) → random dodela po splitu (split = % saobraćaja za B).
export function assignAbVariant(opts: {
	req: IncomingMessage;
	res: ServerResponse;
	parentSlug: string;
	ab: AbBlock;
	abQuery?: string | string[];
}): {slug: string; isVariant: boolean} {
	const {req, res, parentSlug, ab} = opts;
	const name = abCookieName(parentSlug);
	const force = String(Array.isArray(opts.abQuery) ? opts.abQuery[0] : opts.abQuery || '').toLowerCase();

	let chosen: string | null = null;
	if (force === 'a') chosen = parentSlug;
	else if (force === 'b') chosen = ab.variant_slug;

	if (!chosen) {
		const cookie = readCookie(req, name);
		if (cookie === ab.variant_slug) return {slug: ab.variant_slug, isVariant: true};
		if (cookie === parentSlug) return {slug: parentSlug, isVariant: false};
		chosen = Math.random() * 100 < (Number(ab.split) || 50) ? ab.variant_slug : parentSlug;
	}
	appendSetCookie(res, name, chosen);
	return {slug: chosen, isVariant: chosen === ab.variant_slug};
}
