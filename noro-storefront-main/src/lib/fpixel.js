// The pixel ID is not read here: `_app.tsx` initialises fbq with the ID supplied
// by the CRM tracking bundle, so a NEXT_PUBLIC_FACEBOOK_PIXEL_ID export would be
// a second, silently-unused source of truth. Only `event` is consumed
// (components/modules/Form on order completion).
export const event = (name, options = {}) => {
	if (typeof window !== 'undefined' && window.fbq) {
		window.fbq('track', name, options);
	}
};
