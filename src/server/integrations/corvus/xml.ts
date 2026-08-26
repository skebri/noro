import {CorvusError} from './errors';

/**
 * A deliberately small XML reader for CorvusPay management-API responses.
 *
 * The API answers with flat documents — `<order>…</order>`, `<trans-status>…</trans-status>`
 * — whose children are leaf elements holding text, with `nil="true"` marking an absent
 * value, plus one nested shape: `<errors><order>…</order><description>…</description></errors>`
 * (manual v5.3.29, §6.2–§6.4). Nothing here needs namespaces, CDATA, processing instructions
 * beyond the prolog, DOCTYPEs or external entities — and refusing them is a feature:
 * a DOCTYPE in a payment response is a reason to stop, not a reason to resolve it.
 *
 * Written rather than depended on so that the payment path adds no dependency whose
 * parser options (entity expansion, prototype-polluting attribute names) would need
 * auditing.
 */

export type XmlElement = {
	readonly name: string;
	readonly attributes: Readonly<Record<string, string>>;
	readonly children: readonly XmlElement[];
	/** Concatenated text content of this element (children excluded), entity-decoded and trimmed. */
	readonly text: string;
};

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;

function decodeEntities(value: string): string {
	return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
		switch (entity) {
			case 'amp':
				return '&';
			case 'lt':
				return '<';
			case 'gt':
				return '>';
			case 'quot':
				return '"';
			case 'apos':
				return "'";
			default: {
				const code = entity.startsWith('#x') ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
				return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
			}
		}
	});
}

function unparseable(detail: string): CorvusError {
	return new CorvusError('response_unparseable', `CorvusPay XML response could not be parsed: ${detail}.`);
}

type Frame = {name: string; attributes: Record<string, string>; children: XmlElement[]; text: string[]};

/**
 * Parses one document and returns its root element.
 *
 * Attribute values and text are entity-decoded. Element and attribute names are validated
 * against a conservative pattern, and `__proto__`-style names are refused with the rest of
 * the invalid ones, so the returned objects can be used as plain records.
 */
export function parseCorvusXml(source: string): XmlElement {
	if (typeof source !== 'string' || source.trim().length === 0) throw unparseable('empty body');
	if (source.length > 512 * 1024) throw unparseable('body exceeds 512 KiB');

	let position = 0;
	const input = source;
	const stack: Frame[] = [];
	let root: XmlElement | null = null;

	const skipWhitespace = () => {
		while (position < input.length && /\s/.test(input[position]!)) position += 1;
	};

	skipWhitespace();
	if (input.startsWith('<?xml', position)) {
		const end = input.indexOf('?>', position);
		if (end === -1) throw unparseable('unterminated prolog');
		position = end + 2;
	}

	while (position < input.length) {
		if (input[position] !== '<') {
			const next = input.indexOf('<', position);
			const textEnd = next === -1 ? input.length : next;
			const raw = input.slice(position, textEnd);
			if (stack.length === 0) {
				if (raw.trim().length > 0) throw unparseable('text outside the root element');
			} else {
				stack[stack.length - 1]!.text.push(raw);
			}
			position = textEnd;
			continue;
		}

		if (input.startsWith('<!--', position)) {
			const end = input.indexOf('-->', position + 4);
			if (end === -1) throw unparseable('unterminated comment');
			position = end + 3;
			continue;
		}
		if (input.startsWith('<!', position) || input.startsWith('<?', position)) {
			throw unparseable('DOCTYPE, CDATA and processing instructions are not accepted');
		}

		if (input.startsWith('</', position)) {
			const end = input.indexOf('>', position);
			if (end === -1) throw unparseable('unterminated closing tag');
			const name = input.slice(position + 2, end).trim();
			const frame = stack.pop();
			if (!frame || frame.name !== name) throw unparseable(`mismatched closing tag ${name}`);
			const element: XmlElement = {
				name: frame.name,
				attributes: Object.freeze(frame.attributes),
				children: Object.freeze(frame.children),
				text: decodeEntities(frame.text.join('')).trim(),
			};
			if (stack.length === 0) {
				if (root !== null) throw unparseable('more than one root element');
				root = element;
			} else {
				stack[stack.length - 1]!.children.push(element);
			}
			position = end + 1;
			continue;
		}

		// Opening or self-closing tag.
		const end = input.indexOf('>', position);
		if (end === -1) throw unparseable('unterminated tag');
		let tag = input.slice(position + 1, end);
		const selfClosing = tag.endsWith('/');
		if (selfClosing) tag = tag.slice(0, -1);
		const nameMatch = /^([^\s]+)([\s\S]*)$/.exec(tag.trim());
		if (!nameMatch) throw unparseable('empty tag name');
		const name = nameMatch[1]!;
		if (!NAME.test(name) || name === '__proto__') throw unparseable(`invalid element name`);
		const attributes: Record<string, string> = Object.create(null);
		const attributeSource = nameMatch[2] ?? '';
		const attributePattern = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
		let attribute: RegExpExecArray | null;
		while ((attribute = attributePattern.exec(attributeSource)) !== null) {
			const attributeName = attribute[1]!;
			if (attributeName === '__proto__') throw unparseable('invalid attribute name');
			attributes[attributeName] = decodeEntities(attribute[2] ?? attribute[3] ?? '');
		}
		if (attributeSource.replace(attributePattern, '').trim().length > 0) throw unparseable(`malformed attributes on ${name}`);

		if (root !== null && stack.length === 0) throw unparseable('more than one root element');

		if (selfClosing) {
			const element: XmlElement = {name, attributes: Object.freeze(attributes), children: Object.freeze([]), text: ''};
			if (stack.length === 0) root = element;
			else stack[stack.length - 1]!.children.push(element);
		} else {
			stack.push({name, attributes, children: [], text: []});
		}
		position = end + 1;
	}

	if (stack.length > 0) throw unparseable(`unclosed element ${stack[stack.length - 1]!.name}`);
	if (root === null) throw unparseable('no root element');
	return root;
}

/**
 * The leaf values of an element as a record: `text`, or `null` where `nil="true"` or the
 * element is empty. Nested elements are skipped; use `child()` for those.
 */
export function leafValues(element: XmlElement): Readonly<Record<string, string | null>> {
	const out: Record<string, string | null> = Object.create(null);
	for (const child of element.children) {
		if (child.children.length > 0) continue;
		out[child.name] = child.attributes.nil === 'true' || child.text.length === 0 ? null : child.text;
	}
	return out;
}

export function child(element: XmlElement, name: string): XmlElement | null {
	return element.children.find(candidate => candidate.name === name) ?? null;
}
