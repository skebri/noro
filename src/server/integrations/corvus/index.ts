/**
 * The CorvusPay adapter.
 *
 * Infrastructure only: signing, hashing, amount formatting, the hosted-form builder, the
 * return verifier and the management-API client. It knows nothing about orders, markets or
 * payment state — `src/modules/payments` owns those and imports this. Nothing in this
 * directory may import `@/modules/**` (ESLint enforces it; `tests/crm-compatibility-boundary`
 * asserts it), so every type here is the adapter's own.
 *
 * Import from here, never from the files inside.
 */

export {
	corvusNumericCurrencyCode,
	formatCorvusAmount,
	isCorvusCurrency,
	parseCorvusMajorAmount,
	parseCorvusMinorAmount,
} from './amount';
export type {CorvusCheckoutForm, CorvusCheckoutFormInput, CorvusLanguage} from './checkout-form';
export {
	buildCorvusCheckoutForm,
	CORVUS_API_VERSION,
	CORVUS_BEST_BEFORE_MAX_SECONDS,
	CORVUS_LANGUAGES,
	normalizeCorvusCart,
} from './checkout-form';
export type {CorvusAccountConfig, CorvusAccountKey, CorvusConfiguration, CorvusConfigurationSource} from './config';
export {corvusAccount, corvusConfigurationPresence, corvusReturnUrl, parseCorvusConfiguration} from './config';
export type {CorvusErrorCode} from './errors';
export {CorvusCertificateUnavailableError, CorvusError, isCorvusError} from './errors';
export {corvusAmountChangeHash, corvusStatusHash, corvusTransactionHash} from './legacy-hash';
export type {
	CorvusClientCertificate,
	CorvusManagementClient,
	CorvusManagementClientOptions,
	CorvusManagementResult,
	CorvusTransport,
	CorvusTransportRequest,
	CorvusTransportResponse,
} from './management-client';
export {createCorvusManagementClient, httpsCorvusTransport} from './management-client';
export {
	CORVUS_ORDER_NUMBER_MAX_LENGTH,
	CORVUS_ORDER_NUMBER_PATTERN,
	isValidCorvusOrderNumber,
	newCorvusOrderNumber,
} from './order-number';
export type {CorvusReturnParams, SuccessReturnVerification, VerifiedSuccessReturn} from './return';
export {corvusCancelReturnOrderNumber, corvusReturnParamsFrom, verifyCorvusSuccessReturn} from './return';
export type {CorvusFields} from './signature';
export {corvusSignature, corvusSignedMessage, hexDigestsEqual, verifyCorvusSignature} from './signature';
export type {CorvusOutcome, CorvusTransactionStatus} from './status';
export {CORVUS_TRANSACTION_TYPES, corvusOutcomeOf, corvusStatusTimestamp, parseCorvusStatusResponse} from './status';
export type {XmlElement} from './xml';
export {leafValues, parseCorvusXml} from './xml';
