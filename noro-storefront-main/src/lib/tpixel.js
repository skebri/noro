// See fpixel.js: the pixel ID comes from the CRM tracking bundle via _app.tsx,
// not from an environment variable. Only `event` is consumed.
export const event = (name, options = {}) => {
	if (typeof window !== 'undefined' && window.ttq) {
		window.ttq.track(name, options);
	}
};
