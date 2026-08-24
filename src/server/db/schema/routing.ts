import {sql} from 'drizzle-orm';
import {boolean, check, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid} from 'drizzle-orm/pg-core';

import {marketCountries} from './markets.ts';

/**
 * Fulfilment routing.
 *
 * Keyed on a **market participation**, not on a country. Croatia is served by Trackify HR
 * inside the Balkan cash-on-delivery operation and would be served by something else
 * entirely inside a card market; a country-keyed route table has to pick one and be wrong
 * about the other. This is the table that could not exist until `countries` and
 * `market_countries` were separated.
 *
 * ```text
 * market_country  →  oms_routes  →  provider / provider account
 * ```
 *
 * **No secrets live here.** `credentials_reference` names *where* a credential is kept —
 * an environment variable, a deployment secret, a credential manager path, or an n8n
 * credential for an integration n8n owns end to end. A check constraint enforces the
 * scheme, so a pasted API key is rejected by the database rather than stored in a table
 * that any report joins against. The brief describes an existing `oms_routes` with an
 * empty API-key column; that is the pattern being refused, not adopted.
 *
 * **No provider capabilities are asserted.** `capabilities` is `{}` for every seeded
 * route. `docs/architecture/09-integration-audit.md` records sixty capability cells across
 * five providers, all UNKNOWN, and no provider documentation exists in this repository. An
 * empty object is honest; a plausible guess becomes indistinguishable from verified fact
 * within a month.
 *
 * The corresponding domain vocabularies, the reference-scheme validator and route
 * selection live in `src/modules/commerce/routing.ts`. This file is storage only.
 */

/**
 * What kind of fulfilment a route performs.
 *
 * Two values, both grounded in operations that exist: every current Balkan route collects
 * cash at the door, and a card market would not. No third value is invented, because a
 * route type nobody operates is a branch nobody has tested.
 */
export const fulfilmentType = pgEnum('fulfilment_type', ['cod_delivery', 'prepaid_delivery']);

/**
 * How much of a route is automated.
 *
 * The distinction the brief makes and the audit confirms: TOPOMS is an automated
 * integration that works in production, while Bosnia, Montenegro, North Macedonia and
 * Croatia are worked by a person re-typing rows out of a spreadsheet. Both are routes of
 * record and both are enabled — only one may be dispatched to by code. `planned` is
 * configuration that must not be dispatched to at all.
 */
export const omsIntegrationStatus = pgEnum('oms_integration_status', ['automated', 'manual', 'planned']);

export const omsRoutes = pgTable(
	'oms_routes',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** The participation this route fulfils. Cascades with it. */
		marketCountryId: uuid('market_country_id')
			.notNull()
			.references(() => marketCountries.id, {onDelete: 'cascade'}),
		/**
		 * Provider family: `topoms`, `ecomsoft`, `trackify`.
		 *
		 * Text rather than an enum on purpose — onboarding a courier should be a row, not a
		 * migration. A check constraint keeps it a lowercase slug so that a typo is a rejected
		 * insert rather than a route that silently matches nothing.
		 */
		provider: text('provider').notNull(),
		/**
		 * The specific account within that provider: `trackify_hr`, `trackify_cg`.
		 *
		 * Distinct from `provider` because one provider has four accounts and they are not
		 * interchangeable — sending a Croatian parcel to the Montenegro account is a real
		 * failure with no error message.
		 */
		providerAccount: text('provider_account').notNull(),
		fulfilmentType: fulfilmentType('fulfilment_type').notNull(),
		/** Lowest wins. Unique among enabled routes for a participation, see below. */
		priority: integer('priority').notNull().default(0),
		isEnabled: boolean('is_enabled').notNull().default(true),
		integrationStatus: omsIntegrationStatus('integration_status').notNull().default('planned'),
		/** A pointer into secret storage. Never a secret. */
		credentialsReference: text('credentials_reference').notNull(),
		/** Verified provider capabilities. Empty until a provider contract is in hand. */
		capabilities: jsonb('capabilities').notNull().default({}),
		/** Non-secret provider configuration: endpoints, warehouse codes, service levels. */
		configuration: jsonb('configuration').notNull().default({}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		unique('oms_routes_account_per_market_country').on(table.marketCountryId, table.provider, table.providerAccount),
		// Two enabled routes tied on priority make "which courier gets this parcel" depend on
		// row order, and a parcel handed to the wrong courier is not recoverable by re-running
		// anything. Disabled routes may share a priority; they are not candidates.
		uniqueIndex('oms_routes_one_route_per_priority')
			.on(table.marketCountryId, table.priority)
			.where(sql`${table.isEnabled}`),
		check('oms_routes_priority_non_negative', sql`${table.priority} >= 0`),
		check(
			'oms_routes_provider_is_slug',
			sql`${table.provider} ~ '^[a-z0-9_]{2,60}$' and ${table.providerAccount} ~ '^[a-z0-9_]{2,60}$'`,
		),
		// The rule that keeps §6 of the owner decisions true in storage rather than in a
		// comment: a value with no scheme prefix cannot be inserted, so a raw API key cannot
		// be pasted into this column by accident. Kept in step with
		// `CREDENTIALS_REFERENCE_SCHEMES` in src/modules/commerce/routing.ts.
		check(
			'oms_routes_credentials_reference_is_a_pointer',
			sql`${table.credentialsReference} ~ '^(env|secret|vault|n8n):[A-Za-z0-9_][A-Za-z0-9_./-]{0,190}$'`,
		),
	],
);
