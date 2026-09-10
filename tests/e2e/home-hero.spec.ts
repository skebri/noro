import {expect, test, type Locator, type Page} from '@playwright/test';

import {timingFor} from '../../src/components/noro/sections/HeroOrbit/timeline';
import {HOME_CONTENT} from '../../src/lib/homeContent';
import {getHeroOrbitContent} from '../../src/lib/heroOrbitContent';
import {productHref} from '../../src/lib/productHref';

const LAB_URL = '/ui-lab?hero=orbit';
const CLUSTER_SELECTOR = '[data-hero-disc]';
// Measured reference slots, independent of the implementation's geometry table.
const SLOT_ANGLES = [-85, -25, 35, 95, 155, -145];
const SLOT_Z_ORDER = [6, 2, 4, 5, 3, 1];
const ORBIT_CONTENT = getHeroOrbitContent('RS');
const ORBIT_TIMING = timingFor(ORBIT_CONTENT.carousel.length);
const CLUSTER_TITLES = [ORBIT_CONTENT.anchor, ...ORBIT_CONTENT.satellites].map(disc => disc.alt);

async function seekHero(hero: Locator, timeMs: number) {
	await hero.evaluate((element, time) => {
		for (const animation of element.getAnimations({subtree: true})) {
			animation.currentTime = time;
			animation.pause();
		}
	}, timeMs);
}

function recordBrowserErrors(page: Page) {
	const errors: string[] = [];
	page.on('pageerror', error => errors.push(error.message));
	page.on('console', message => {
		if (message.type() === 'error') errors.push(message.text());
	});
	return errors;
}

async function loopTime(hero: Locator) {
	return hero.evaluate(element => {
		const anims = element.getAnimations({subtree: true});
		for (const a of anims) {
			if (typeof a.currentTime === 'number' && Number.isFinite(a.currentTime)) {
				return a.currentTime;
			}
		}
		return -1;
	});
}

async function expectStaticCluster(hero: Locator) {
	await expect(hero).toHaveAttribute('data-hero-state', 'static');
	await expect(hero.locator(CLUSTER_SELECTOR)).toHaveCount(6);
	const discs = await hero.locator(CLUSTER_SELECTOR).evaluateAll(elements => elements.map(element => {
		const style = getComputedStyle(element);
		const box = element.getBoundingClientRect();
		return {
			slot: element.getAttribute('data-hero-disc'),
			opacity: Number(style.opacity),
			visibility: style.visibility,
			width: box.width,
			height: box.height,
		};
	}));
	expect(discs.map(disc => disc.slot).sort()).toEqual(['0', '1', '2', '3', '4', '5']);
	for (const disc of discs) {
		expect(disc.opacity, `S${disc.slot} opacity`).toBe(1);
		expect(disc.visibility, `S${disc.slot} visibility`).toBe('visible');
		expect(disc.width, `S${disc.slot} width`).toBeGreaterThan(0);
		expect(Math.abs(disc.width - disc.height), `S${disc.slot} remains circular`).toBeLessThan(1);
	}
	// Reduced motion must remove motion, including hidden carousel/intro layers.
	expect(await hero.evaluate(element => element.getAnimations({subtree: true}).length)).toBe(0);
}

test.describe('home orbit hero', () => {
	test('the initial server HTML contains the Rest canvas, wordmark, headline and CTA', async ({request, page}) => {
		const response = await request.get('/');
		expect(response.status()).toBe(200);
		// DOMParser does not hydrate or execute scripts. Content inside __NEXT_DATA__ alone
		// cannot satisfy these assertions: these are actual nodes in the response document.
		const source = await page.evaluate(html => {
			const document = new DOMParser().parseFromString(html, 'text/html');
			const hero = document.querySelector('[data-testid="hero-orbit"]');
			const wordmark = hero?.querySelector('[data-testid="hero-orbit-wordmark"]');
			const microRow = hero?.querySelector('[data-testid="hero-orbit-micro-row"]');
			return {
				heroCount: document.querySelectorAll('[data-testid="hero-orbit"]').length,
				state: hero?.getAttribute('data-hero-state'),
				canvas: !!hero?.querySelector('[data-testid="hero-orbit-canvas"]'),
				wordmark: {tag: wordmark?.tagName, role: wordmark?.getAttribute('role'), label: wordmark?.getAttribute('aria-label')},
				headings: Array.from(document.querySelectorAll('h1'), heading => heading.textContent),
				microText: microRow?.textContent,
				links: Array.from(microRow?.querySelectorAll('a') ?? [], link => ({href: link.getAttribute('href'), text: link.textContent})),
			};
		}, await response.text());
		expect(source.heroCount).toBe(1);
		expect(source.state).toBe('rest');
		expect(source.canvas).toBe(true);
		expect(ORBIT_CONTENT.wordmark.kind).toBe('svg');
		if (ORBIT_CONTENT.wordmark.kind !== 'svg') throw new Error('The approved hero wordmark must use the original SVG');
		expect(source.wordmark).toEqual({tag: 'svg', role: 'img', label: ORBIT_CONTENT.wordmark.label});
		expect(source.headings).toHaveLength(1);
		for (const line of HOME_CONTENT.hero.titleLines) expect(source.headings[0]).toContain(line);
		expect(source.microText).toContain(HOME_CONTENT.hero.sub);
		expect(source.links).toContainEqual({href: HOME_CONTENT.hero.ctaHref, text: HOME_CONTENT.hero.cta});
	});

	test('Rest is visible without JavaScript with carousel disc D visible and small cluster discs hidden', async ({browser, baseURL}) => {
		const context = await browser.newContext({baseURL, javaScriptEnabled: false, viewport: {width: 1440, height: 1000}});
		try {
			const page = await context.newPage();
			await page.goto('/');
			const hero = page.getByTestId('hero-orbit');
			await expect(hero).toHaveAttribute('data-hero-state', 'rest');
			await expect(hero.getByTestId('hero-orbit-wordmark')).toBeVisible();
			await expect(hero.getByTestId('hero-orbit-micro-row')).toBeVisible();
			await expect(hero.locator(CLUSTER_SELECTOR)).toHaveCount(6);
			const visible = await hero.locator(CLUSTER_SELECTOR).evaluateAll(elements => elements.map(element =>
				element.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}),
			));
			expect(visible).toEqual([true, false, false, false, false, false]);
			const carouselVisible = await hero.locator('[data-hero-carousel]').evaluate(element =>
				(element as HTMLElement).checkVisibility({checkOpacity: true, checkVisibilityCSS: true}),
			);
			expect(carouselVisible).toBe(true);
		} finally {
			await context.close();
		}
	});

	test('keeps one content headline, decorative discs and a static carousel LCP image', async ({page}) => {
		await page.emulateMedia({reducedMotion: 'reduce'});
		const pageErrors: string[] = [];
		page.on('pageerror', error => pageErrors.push(error.message));
		await page.goto('/');
		const hero = page.getByTestId('hero-orbit');
		await expectStaticCluster(hero);
		await expect(page.locator('h1')).toHaveCount(1);
		for (const line of HOME_CONTENT.hero.titleLines) await expect(hero.locator('h1')).toContainText(line);
		await expect(hero.getByTestId('hero-orbit-discs')).not.toHaveAttribute('aria-hidden', 'true');
		const discLinks = hero.getByTestId('hero-orbit-discs').getByRole('link');
		await expect(discLinks).toHaveCount(6);
		for (const link of await discLinks.all()) {
			await expect(link).toHaveAttribute('tabindex', '0');
		}
		for (const title of CLUSTER_TITLES) {
			await expect(hero.getByTestId('hero-orbit-discs').getByRole('link', {name: title})).toHaveAttribute('href', productHref(
				[ORBIT_CONTENT.anchor, ...ORBIT_CONTENT.satellites].find(disc => disc.alt === title)!.handle,
			));
		}
		await expect(hero.locator('[aria-live], [role="status"], [role="alert"]')).toHaveCount(0);
		await expect(hero.locator('script[type="application/ld+json"]')).toHaveCount(0);
		await expect(hero.getByRole('link', {name: HOME_CONTENT.hero.cta, exact: true})).toHaveAttribute('href', HOME_CONTENT.hero.ctaHref);
		const carousel0 = hero.locator('[data-hero-carousel] [data-index="0"] img');
		await expect(carousel0).toHaveAttribute('alt', /\S/);
		await expect(carousel0).toHaveAttribute('sizes', '(max-width: 767px) 50vw, 42vw');
		await expect(carousel0).toHaveAttribute('fetchpriority', 'high');
		const src = await carousel0.getAttribute('src') ?? '';
		expect(src).toMatch(/\/images\/shop\/hero\/.+-1024\.webp/);
		expect(src).not.toContain('/_next/image');
		const srcset = await carousel0.getAttribute('srcset');
		if (srcset) expect(srcset).not.toContain('/_next/image');
		const anchorSource = new URL(src, page.url());
		expect(anchorSource.pathname).toMatch(/^\/images\/shop\/hero\/.+-1024\.webp$/);
		await expect.poll(() => carousel0.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
		expect(pageErrors).toEqual([]);
	});

	for (const viewport of [{width: 390, height: 844}, {width: 768, height: 1024}, {width: 1440, height: 1000}]) {
		test(`reduced motion holds six correctly placed discs without overflow at ${viewport.width}px`, async ({page}) => {
			const pageErrors: string[] = [];
			page.on('pageerror', error => pageErrors.push(error.message));
			await page.setViewportSize(viewport);
			await page.emulateMedia({reducedMotion: 'reduce'});
			await page.goto('/');
			const hero = page.getByTestId('hero-orbit');
			await expectStaticCluster(hero);
			const geometry = await hero.evaluate(element => {
				const stage = element.querySelector('[data-testid="hero-orbit-stage"]')!.getBoundingClientRect();
				const canvas = element.querySelector('[data-testid="hero-orbit-canvas"]')!.getBoundingClientRect();
				const micro = element.querySelector('[data-testid="hero-orbit-micro-row"]')!.getBoundingClientRect();
				return {
					center: {x: stage.x + stage.width / 2, y: stage.y + stage.height / 2},
					canvas: {top: canvas.top, bottom: canvas.bottom},
					microTop: micro.top,
					discs: Array.from(element.querySelectorAll('[data-hero-disc]'), disc => {
						const box = disc.getBoundingClientRect();
						const slot = disc.closest('[data-hero-slot]');
						return {slot: Number(disc.getAttribute('data-hero-disc')), x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, left: box.left, right: box.right, top: box.top, bottom: box.bottom, z: slot ? Number(getComputedStyle(slot).zIndex) : null};
					}),
					scrollWidth: document.documentElement.scrollWidth,
					clientWidth: document.documentElement.clientWidth,
				};
			});
			for (const disc of geometry.discs) {
				const angle = SLOT_ANGLES[disc.slot] * Math.PI / 180;
				expect(Math.abs(disc.x - geometry.center.x - disc.width * Math.cos(angle)), `S${disc.slot} x`).toBeLessThan(1);
				expect(Math.abs(disc.y - geometry.center.y - disc.width * Math.sin(angle)), `S${disc.slot} y`).toBeLessThan(1);
				expect(disc.z, `S${disc.slot} stacking`).toBe(SLOT_Z_ORDER[disc.slot]);
				expect(disc.left).toBeGreaterThanOrEqual(0);
				expect(disc.right).toBeLessThanOrEqual(viewport.width);
				expect(disc.top).toBeGreaterThanOrEqual(geometry.canvas.top + 16);
				expect(disc.bottom).toBeLessThanOrEqual(geometry.microTop - 16);
			}
			expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
			expect(pageErrors).toEqual([]);
		});
	}
});

test.describe('isolated orbit lifecycle', () => {
	test.use({viewport: {width: 1440, height: 1100}});
	test.beforeEach(async ({page}) => {
		await page.emulateMedia({reducedMotion: 'no-preference'});
	});

	test('data-hero-motion="off" switches running motion to a stable six-disc cluster', async ({page}) => {
		const errors = recordBrowserErrors(page);
		await page.goto(LAB_URL);
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await hero.evaluate(element => element.setAttribute('data-hero-motion', 'off'));
		await expectStaticCluster(hero);
		const before = await hero.locator(CLUSTER_SELECTOR).evaluateAll(elements => elements.map(element => getComputedStyle(element).transform));
		await page.waitForTimeout(400);
		const after = await hero.locator(CLUSTER_SELECTOR).evaluateAll(elements => elements.map(element => getComputedStyle(element).transform));
		expect(after).toEqual(before);
		expect(errors).toEqual([]);
	});

	test('visibilitychange pauses the shared timeline and resumes from its elapsed position', async ({page}) => {
		await page.goto(LAB_URL);
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await expect.poll(() => loopTime(hero)).toBeGreaterThan(2000);
		const before = await loopTime(hero);
		// Headless tabs do not reliably background each other. Dispatch the same browser
		// event with both visibility properties changed so this exercises the real handler.
		await page.evaluate(() => {
			Object.defineProperty(document, 'hidden', {configurable: true, value: true});
			Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'hidden'});
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await expect(hero).toHaveAttribute('data-hero-state', 'paused');
		const paused = await loopTime(hero);
		expect(paused).toBeGreaterThanOrEqual(before);
		await page.waitForTimeout(300);
		expect(await loopTime(hero)).toBe(paused);
		await page.evaluate(() => {
			Object.defineProperty(document, 'hidden', {configurable: true, value: false});
			Object.defineProperty(document, 'visibilityState', {configurable: true, value: 'visible'});
			document.dispatchEvent(new Event('visibilitychange'));
		});
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await expect.poll(() => loopTime(hero)).toBeGreaterThan(paused + 100);
	});

	test('scrolling out of view pauses motion and returning does not replay the intro', async ({page}) => {
		await page.goto(LAB_URL);
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await expect.poll(() => loopTime(hero)).toBeGreaterThan(2000);
		const before = await loopTime(hero);
		await page.evaluate(() => {
			const spacer = document.createElement('div');
			spacer.style.height = '200vh';
			spacer.setAttribute('aria-hidden', 'true');
			document.body.appendChild(spacer);
			window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'});
		});
		await expect(hero).toHaveAttribute('data-hero-state', 'paused');
		const paused = await loopTime(hero);
		expect(paused).toBeGreaterThanOrEqual(before);
		await page.waitForTimeout(300);
		expect(await loopTime(hero)).toBe(paused);
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await expect.poll(() => loopTime(hero)).toBeGreaterThan(paused + 100);
	});

	test('animates autonomously on / without test hooks: running animations exist and carousel advances', async ({page}) => {
		const errors = recordBrowserErrors(page);
		await page.goto('/');
		
		// Verify running animations start autonomously on /
		await expect.poll(async () => {
			return page.evaluate(() => {
				const hero = document.querySelector('[data-testid="hero-orbit"]');
				const anims = hero ? hero.getAnimations({subtree: true}) : [];
				return anims.filter(a => a.playState === 'running').length;
			});
		}, {timeout: 6000}).toBeGreaterThanOrEqual(1);

		// Record current image index
		const firstObservedImage = await page.evaluate(() => {
			const layers = Array.from(document.querySelectorAll('[data-hero-carousel] [data-index]'));
			const visible = layers.find(l => Number(getComputedStyle(l).opacity) > 0.5);
			return Number(visible?.getAttribute('data-index') ?? 0);
		});

		// Wait 3.5s and verify the visible carousel image advances
		await page.waitForTimeout(3500);
		const laterObservedImage = await page.evaluate(() => {
			const layers = Array.from(document.querySelectorAll('[data-hero-carousel] [data-index]'));
			const visible = layers.find(l => Number(getComputedStyle(l).opacity) > 0.5);
			return Number(visible?.getAttribute('data-index') ?? 0);
		});
		expect(laterObservedImage).not.toBe(firstObservedImage);
		expect(errors).toEqual([]);
	});

	test('clicking the anchor disc during cluster hold navigates to its PDP', async ({page}) => {
		await page.goto('/');
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await seekHero(hero, ORBIT_TIMING.clusterHoldStart + 200);
		await hero.locator('[data-hero-disc="0"]').click();
		await expect(page).toHaveURL(productHref(ORBIT_CONTENT.anchor.handle));
	});

	test('a click at a slot centre during bloom does not navigate', async ({page}) => {
		await page.goto('/');
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await seekHero(hero, ORBIT_TIMING.bloomStart + 300);
		const point = await hero.evaluate(element => {
			const stage = element.querySelector('[data-testid="hero-orbit-stage"]')!.getBoundingClientRect();
			const disc = element.querySelector('[data-hero-disc="0"]')!.getBoundingClientRect();
			const angle = 95 * Math.PI / 180;
			return {x: stage.x + stage.width / 2 + disc.width * Math.cos(angle), y: stage.y + stage.height / 2 + disc.width * Math.sin(angle)};
		});
		await page.mouse.click(point.x, point.y);
		await expect(page).toHaveURL('/');
	});

	test('running motion keeps the disc layer aria-hidden without tabbable links', async ({page}) => {
		await page.goto('/');
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		const discs = hero.getByTestId('hero-orbit-discs');
		await expect(discs).toHaveAttribute('aria-hidden', 'true');
		await expect(discs.locator('a[tabindex="0"], a:not([tabindex])')).toHaveCount(0);
		await expect(discs.getByRole('link')).toHaveCount(0);
	});

	test('after pause, Tab reaches all six cluster links by product name', async ({page}) => {
		await page.goto('/');
		const hero = page.getByTestId('hero-orbit');
		await hero.scrollIntoViewIfNeeded();
		await expect(hero).toHaveAttribute('data-hero-state', 'running');
		await hero.getByRole('button', {name: HOME_CONTENT.hero.pauseLabel || 'Pauziraj animaciju'}).click();
		await expect(hero).toHaveAttribute('data-hero-state', 'paused');
		const discs = hero.getByTestId('hero-orbit-discs');
		await expect(discs).not.toHaveAttribute('aria-hidden', 'true');
		const names: string[] = [];
		for (let step = 0; step < 40 && names.length < 6; step++) {
			await page.keyboard.press('Tab');
			const label = await page.evaluate(() => {
				const active = document.activeElement;
				if (!(active instanceof HTMLElement)) return '';
				return active.getAttribute('aria-label') || active.textContent || '';
			});
			if (CLUSTER_TITLES.includes(label) && !names.includes(label)) names.push(label);
		}
		expect(names.sort()).toEqual([...CLUSTER_TITLES].sort());
	});
});
