import {useState} from 'react';

import {getHeroOrbitContent} from '@/lib/heroOrbitContent';

import HeroOrbit from './sections/HeroOrbit';
import {loopDuration, phaseCues} from './sections/HeroOrbit/constants';
import {stateAt} from './sections/HeroOrbit/timeline';

const content = getHeroOrbitContent('RS');
const cues = phaseCues(content.carousel.length);

/** Internal motion controls. This component is never imported by the homepage. */
export default function HeroOrbitLab() {
	const [timeMs, setTimeMs] = useState<number>();
	const [paused, setPaused] = useState(false);
	const [speed, setSpeed] = useState(1);
	const [reducedMotion, setReducedMotion] = useState(false);
	const [run, setRun] = useState(0);

	return (
		<section className="orbit-lab" aria-label="Hero orbit preview">
			<div className="orbit-lab__controls">
				<div className="orbit-lab__heading">
					<h2>Orbit circles</h2>
					<p>{content.carousel.length} products · {loopDuration(content.carousel.length) / 1000}s loop</p>
				</div>
				<div className="orbit-lab__buttons" role="group" aria-label="Playback">
					<button type="button" onClick={() => {
						if (timeMs != null && timeMs < 0) setTimeMs(undefined);
						setPaused(!paused);
					}} disabled={reducedMotion}>{paused ? 'Play' : 'Pause'}</button>
					<button type="button" onClick={() => {
						setTimeMs(undefined);
						setPaused(false);
						setReducedMotion(false);
						setRun(value => value + 1);
					}}>Restart intro</button>
					<label>
						Speed
						<select aria-label="Animation speed" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
							<option value={1}>×1</option>
							<option value={0.25}>×0.25</option>
						</select>
					</label>
					<label>
						<input type="checkbox" checked={reducedMotion} onChange={event => setReducedMotion(event.target.checked)} />
						Reduced motion
					</label>
				</div>
				<div className="orbit-lab__buttons" role="group" aria-label="Jump to phase">
					{cues.map(cue => (
						<button type="button" key={cue.label} aria-pressed={timeMs === cue.timeMs} onClick={() => {
							setReducedMotion(false);
							setTimeMs(cue.timeMs);
							setPaused(true);
						}}>{cue.label}</button>
					))}
				</div>
			</div>
			<HeroOrbit
				key={run}
				content={content}
				preview={{
					timeMs,
					paused,
					speed,
					reducedMotion,
					phase: timeMs != null && timeMs >= 0 ? stateAt(timeMs, {carouselCount: content.carousel.length}).phase : null,
				}}
			/>
			<style jsx>{`
				.orbit-lab__controls {
					padding: var(--nn-space-6) var(--nn-gutter-desktop);
					background: var(--nn-surface-elevated);
					border-bottom: 1px solid var(--nn-border);
					display: grid;
					gap: var(--nn-space-4);
				}
				.orbit-lab__heading { display:flex; align-items:baseline; flex-wrap:wrap; gap:var(--nn-space-4); }
				h2 { font:700 1.25rem var(--nn-font-display); color:var(--nn-text-primary); }
				p { font-size:.8125rem; color:var(--nn-text-secondary); }
				.orbit-lab__buttons { display:flex; flex-wrap:wrap; align-items:center; gap:var(--nn-space-2); }
				button, select {
					font:600 .8125rem var(--nn-font-body);
					padding:10px 14px;
					border:1px solid var(--nn-border);
					border-radius:var(--nn-radius-full);
					background:var(--nn-surface-light);
					color:var(--nn-text-primary);
					cursor:pointer;
				}
				button[aria-pressed='true'] { background:var(--nn-text-primary); color:var(--nn-text-inverse); }
				button:disabled { opacity:.5; cursor:default; }
				button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--nn-brand-primary); outline-offset:3px; }
				label { display:inline-flex; align-items:center; gap:8px; font-size:.8125rem; padding:0 6px; }
				input { accent-color:var(--nn-brand-primary); width:16px; height:16px; }
				@media(max-width:767px) { .orbit-lab__controls { padding:var(--nn-space-5) var(--nn-gutter-mobile); } }
			`}</style>
		</section>
	);
}
