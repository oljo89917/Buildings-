import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Menu, X, Dumbbell, Shirt, Utensils, Swords, Eye, EyeOff, Flame, Compass, Navigation } from 'lucide-react';
import { StreetCodeEngine } from './game/StreetCodeEngine';
import { arenaTiers, crossStreets, LANE_X, locations, neighborhoods, outfits, suburb } from './game/world';
import type { ActiveMenuType, GymStationId, HudSnapshot, LocationDef } from './game/types';

const COMPASS_DEGREES = Array.from({ length: 19 }, (_, i) => -90 + i * 10);

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

const INITIAL_HUD: HudSnapshot = {
  player: {
    health: 100,
    maxHealth: 100,
    cash: 0,
    reputation: 0,
    strength: 1,
    defense: 1,
    stamina: 100,
    maxStamina: 100,
    speed: 1,
    heat: 0,
    arenaRank: 0,
    wins: 0,
    outfit: 0,
    gymSessions: 0,
    drive: 65,
  },
  ownedOutfits: [0],
  gameMode: 'city',
  arenaWave: 0,
  enemyHealth: null,
  enemyMaxHealth: null,
  enemyLabel: null,
  neighborhood: 'DOWNTOWN',
  interactionLabel: null,
  interactionKind: null,
  activeWorkout: null,
  inFight: false,
  compassHeading: 0,
  compassMarkers: [],
  playerPos: { x: 0, z: 14, yaw: 0 },
  mapBlips: [],
  popups: [],
  muted: false,
  gameOver: false,
};

const GYM_STATION_GUIDE: { id: GymStationId; name: string; train: string; cost: number }[] = [
  { id: 'heavy_bag', name: 'Heavy Punching Bag', train: '+1 Strength (Back-Left)', cost: 22 },
  { id: 'bench_press', name: 'Iron Bench Press', train: '+1 Str & +15 Max HP (Back-Right)', cost: 26 },
  { id: 'speed_bag', name: 'Speed Bag Platform', train: '+1 Def & +0.15 Speed (Front-Left)', cost: 20 },
  { id: 'jump_rope', name: 'Conditioning & Jump Rope', train: '+15 Max Stam & +0.15 Spd (Front-Right)', cost: 20 },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<StreetCodeEngine | null>(null);
  const compassFrameRef = useRef<HTMLDivElement | null>(null);
  const joystickRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);
  const joystickPointerRef = useRef<number | null>(null);
  const runPointerRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const msgTimerRef = useRef<number | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [message, setMessage] = useState<string>('');
  const [menu, setMenu] = useState<ActiveMenuType>(null);
  const [selectedMapId, setSelectedMapId] = useState<LocationDef['id']>('gym');
  const [hudHidden, setHudHidden] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [runHeld, setRunHeld] = useState(false);

  const showMessage = useCallback((text: string, duration = 2600) => {
    setMessage(text);
    if (msgTimerRef.current) window.clearTimeout(msgTimerRef.current);
    msgTimerRef.current = window.setTimeout(() => setMessage(''), duration);
  }, []);

  const openMenu = useCallback((next: ActiveMenuType) => {
    setMenu(next);
    engineRef.current?.setMenuOpen(next !== null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'm' && !hud.activeWorkout) {
        e.preventDefault();
        openMenu(menu === 'map' ? null : 'map');
      } else if (k === 'escape' && menu) {
        e.preventDefault();
        openMenu(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hud.activeWorkout, menu, openMenu]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new StreetCodeEngine(el, {
      onMessage: showMessage,
      onHudUpdate: (snapshot) => setHud(snapshot),
      onOpenInteractionMenu: (kind) => {
        if (kind === 'gym' || kind === 'shop' || kind === 'diner' || kind === 'grill' || kind === 'arena') {
          openMenu(kind);
        }
      },
      onContextLostChange: (lost) => setContextLost(lost),
    });

    engineRef.current = engine;

    const updateCompassSize = () => {
      if (compassFrameRef.current) {
        engine.setCompassWidth(compassFrameRef.current.clientWidth || 340);
      }
    };
    updateCompassSize();

    const ro = new ResizeObserver(() => {
      engine.resize();
      updateCompassSize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      if (msgTimerRef.current) window.clearTimeout(msgTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, [openMenu, showMessage]);

  // Virtual Joystick Handlers
  const updateJoystick = (clientX: number, clientY: number) => {
    const joy = joystickRef.current;
    const knob = knobRef.current;
    if (!joy || !knob) return;
    const r = joy.getBoundingClientRect();
    let dx = clientX - (r.left + r.width / 2);
    let dy = clientY - (r.top + r.height / 2);
    const max = Math.max(1, r.width * 0.34);
    const len = Math.hypot(dx, dy);
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    engineRef.current?.setJoystick(dx / max, dy / max);
  };

  const resetJoystick = () => {
    joystickPointerRef.current = null;
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
    engineRef.current?.setJoystick(0, 0);
  };

  const p = hud.player;
  const hpPct = Math.max(0, Math.min(100, (p.health / p.maxHealth) * 100));
  const stamPct = Math.max(0, Math.min(100, (p.stamina / p.maxStamina) * 100));
  const drivePct = Math.max(0, Math.min(100, p.drive));
  const driveLabel =
    drivePct >= 70 ? 'FIRED UP' : drivePct >= 30 ? 'STEADY' : drivePct >= 15 ? 'LOW DRIVE' : 'BURNED OUT';
  const driveTextColor =
    drivePct >= 70 ? 'text-fuchsia-300' : drivePct >= 30 ? 'text-sky-300' : drivePct >= 15 ? 'text-orange-300' : 'text-red-400';
  const driveBarColor =
    drivePct >= 70 ? 'bg-fuchsia-500' : drivePct >= 30 ? 'bg-sky-400' : drivePct >= 15 ? 'bg-orange-500' : 'bg-red-600';
  const wantedStars = Math.ceil(p.heat / 20);
  const compassW = compassFrameRef.current?.clientWidth || 360;
  const halfRange = (75 * Math.PI) / 180;
  const pxPerRad = (compassW * 0.44) / halfRange;
  const northRel = normalizeAngle(-hud.compassHeading);
  const northX = Math.max(12, Math.min(compassW - 12, compassW / 2 + northRel * pxPerRad));

  return (
    <div className="relative w-full h-full overflow-hidden bg-stone-950 select-none">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-stone-950/90 text-amber-100">
          <div className="border border-amber-200/30 bg-stone-900 px-6 py-4 rounded-lg text-center">
            <p className="font-display text-xl tracking-wide">Graphics Context Paused</p>
            <p className="text-sm text-stone-400 mt-1">Restoring 3D city viewport...</p>
          </div>
        </div>
      )}

      {/* Floating 3D-Projected Combat / Training Popups */}
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {hud.popups.map((pop) => (
          <div
            key={pop.id}
            className="absolute font-display font-bold text-base tracking-wide drop-shadow-[0_2px_3px_rgba(0,0,0,0.95)] whitespace-nowrap"
            style={{
              left: `${pop.x}px`,
              top: `${pop.y}px`,
              color: pop.color,
              opacity: pop.opacity,
              transform: 'translate(-50%, -100%)',
            }}
          >
            {pop.text}
          </div>
        ))}
      </div>

      {/* Top HUD Bar (Horizontal-friendly with safe-area padding) */}
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 z-30 flex items-start justify-between gap-2 pt-2 sm:pt-3"
        style={{
          paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
      >
        {/* Top-Left: Menu, Compact Stats & Unobstructed Health/Stamina/Drive Bars */}
        <div className="flex flex-col gap-1.5 shrink-0">
          {!hudHidden && (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Open Menu"
                  onClick={() => openMenu(menu ? null : 'player')}
                  className="pointer-events-auto flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-amber-200/35 bg-stone-950/90 text-amber-100 hover:bg-stone-800 active:scale-95 transition-transform"
                >
                  <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
                <div className="flex items-center gap-1.5 sm:gap-2 rounded-lg border border-amber-200/20 bg-stone-950/85 px-2.5 py-1 text-[11px] sm:text-xs text-stone-200 font-mono-nums">
                  <span className="text-emerald-400 font-bold">${Math.floor(p.cash)}</span>
                  <span className="text-stone-500" aria-hidden="true">·</span>
                  <span className="text-amber-200 truncate max-w-[82px] sm:max-w-none">{hud.neighborhood}</span>
                  <span className="hidden md:inline text-stone-500" aria-hidden="true">·</span>
                  <span className="hidden md:inline">STR {p.strength}</span>
                  {wantedStars > 0 && (
                    <>
                      <span className="text-stone-500" aria-hidden="true">·</span>
                      <span className="text-red-400 font-bold">{wantedStars}★</span>
                    </>
                  )}
                </div>
              </div>

              {/* Health, Stamina & Drive Bars (Top-Left so thumb buttons never block them) */}
              <div className="w-40 sm:w-48 flex flex-col gap-1 rounded-lg border border-amber-200/15 bg-stone-950/80 px-2 py-1.5">
                <div className="h-2 w-full overflow-hidden rounded-full border border-white/55 bg-stone-900">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-100"
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full border border-white/40 bg-stone-900">
                  <div
                    className={`h-full transition-all duration-100 ${stamPct <= 20 ? 'bg-red-600' : 'bg-amber-400'}`}
                    style={{ width: `${stamPct}%` }}
                  />
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full border border-white/35 bg-stone-900">
                  <div
                    className={`h-full transition-all duration-150 ${driveBarColor}`}
                    style={{ width: `${drivePct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[9px] font-mono-nums tracking-wider leading-none pt-0.5">
                  <span className="text-stone-400">HP {Math.floor(p.health)} · DRV {Math.round(drivePct)}%</span>
                  <span className={`font-bold ${driveTextColor}`}>{driveLabel}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Top-Center: Interactive Bearing Compass (Click to Open City Map) */}
        {!hudHidden && hud.gameMode === 'city' && (
          <div className="pointer-events-none flex-1 max-w-[320px] sm:max-w-[420px] mx-auto">
            <div
              ref={compassFrameRef}
              role="button"
              tabIndex={0}
              aria-label="Open City Map"
              title="Click to open full City Map (M)"
              onClick={() => openMenu(menu === 'map' ? null : 'map')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openMenu(menu === 'map' ? null : 'map');
                }
              }}
              className="pointer-events-auto cursor-pointer relative h-9 sm:h-11 w-full overflow-hidden rounded-md border border-amber-200/45 bg-stone-950/90 shadow-md hover:border-amber-300/80 transition-colors"
            >
              {/* Degree Ticks */}
              {COMPASS_DEGREES.map((deg) => {
                const rel = normalizeAngle((deg * Math.PI) / 180 - hud.compassHeading);
                const x = compassW / 2 + rel * pxPerRad;
                const major = deg % 30 === 0;
                if (Math.abs(rel) > halfRange) return null;
                return (
                  <div
                    key={deg}
                    className="pointer-events-none absolute top-0.5 -translate-x-1/2"
                    style={{ left: `${x}px` }}
                  >
                    <div
                      className={`w-px mx-auto ${
                        major ? 'h-2.5 bg-amber-100/90' : 'h-1.5 bg-amber-100/45'
                      }`}
                    />
                    {major && (
                      <div className="text-[8px] font-mono-nums text-amber-100/75 mt-0.5 text-center">
                        {(deg + 360) % 360}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Center hairline */}
              <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-amber-200/40" />

              {/* North Badge */}
              <div
                className="pointer-events-none absolute top-0.5 -translate-x-1/2 flex h-4 w-4 items-center justify-center rounded-full border border-amber-200 bg-red-800 text-[9px] font-bold text-amber-50"
                style={{ left: `${northX}px`, opacity: Math.abs(northRel) <= halfRange ? 1 : 0.4 }}
              >
                N
              </div>

              {/* Subtle Map Hint */}
              <div className="pointer-events-none absolute right-1.5 top-1 text-[8px] font-bold uppercase tracking-wider text-amber-200/55 hidden sm:block">
                Map
              </div>

              {/* Building Bearing Icons */}
              {hud.compassMarkers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  title={`${m.name} (${m.feet} ft ${m.direction}) — Click for Map`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedMapId(m.id);
                    openMenu('map');
                  }}
                  className={`pointer-events-auto absolute top-[24px] sm:top-[29px] -translate-x-1/2 -translate-y-1/2 flex h-5 w-6 items-center justify-center rounded border text-xs transition-colors ${
                    m.near
                      ? 'border-amber-300 bg-stone-800'
                      : 'border-amber-200/50 bg-stone-900/95 hover:bg-stone-800'
                  }`}
                  style={{ left: `${m.xPx}px`, opacity: m.inRange ? 1 : 0.65 }}
                >
                  {m.icon}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Top-Right: Audio & HUD Toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!hudHidden && (
            <button
              type="button"
              aria-label={hud.muted ? 'Unmute Sound' : 'Mute Sound'}
              onClick={() => engineRef.current?.toggleMute()}
              className="pointer-events-auto flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-amber-200/35 bg-stone-950/90 text-amber-100 hover:bg-stone-800"
            >
              {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          )}
          <button
            type="button"
            aria-label="Toggle HUD"
            onClick={() => setHudHidden((prev) => !prev)}
            className="pointer-events-auto flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-amber-200/35 bg-stone-950/90 px-3 text-xs font-semibold text-amber-100 hover:bg-stone-800 whitespace-nowrap shrink-0"
          >
            {hudHidden ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span className="hidden sm:inline">{hudHidden ? 'Show HUD' : 'HUD'}</span>
          </button>
        </div>
      </div>

      {/* Arena Leave Button & Enemy Health Bar */}
      {!hudHidden && hud.gameMode === 'arena' && (
        <div
          className="pointer-events-none absolute top-14 sm:top-16 z-30"
          style={{ right: 'max(0.75rem, env(safe-area-inset-right))' }}
        >
          <button
            type="button"
            onClick={() => engineRef.current?.leaveArena()}
            className="pointer-events-auto rounded-full border border-red-400/50 bg-red-950/90 px-3.5 py-1.5 text-xs font-bold tracking-wide text-amber-50 hover:bg-red-900 whitespace-nowrap"
          >
            Leave Arena
          </button>
        </div>
      )}

      {!hudHidden && hud.enemyHealth !== null && hud.enemyMaxHealth !== null && (
        <div className="pointer-events-none absolute top-14 sm:top-[64px] left-1/2 -translate-x-1/2 z-30 w-44 sm:w-52">
          <div className="text-center text-[10px] font-bold tracking-widest text-red-200 mb-0.5">
            {hud.enemyLabel}
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full border border-white/50 bg-stone-950/90">
            <div
              className="h-full bg-red-600 transition-all duration-100"
              style={{ width: `${Math.max(0, Math.min(100, (hud.enemyHealth / hud.enemyMaxHealth) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Message Banner (Top-Center below Compass/Enemy Bar) */}
      {message && (
        <div className="pointer-events-none absolute top-[62px] sm:top-24 left-1/2 -translate-x-1/2 z-30 max-w-[82vw] sm:max-w-[70vw] px-3.5 py-1 rounded-md border border-amber-200/35 bg-stone-950/90 text-center text-xs sm:text-sm font-medium tracking-wide text-amber-100 shadow-lg">
          {message}
        </div>
      )}

      {/* Interactive Gym Workout Overlay (Bottom-Center, leaves 3D character unobstructed) */}
      {!hudHidden && hud.activeWorkout && (() => {
        const w = hud.activeWorkout;
        const shrinkR = Math.max(14, 46 - w.ringProgress * 20);
        const inSweet = w.ringProgress >= w.sweetStart && w.ringProgress <= w.sweetEnd;
        const inPerfect = Math.abs(w.ringProgress - w.perfectCenter) <= 0.12;
        const ringColor = inPerfect ? '#fbbf24' : inSweet ? '#34d399' : '#f59e0b';

        const renderCirclePad = (
          side: 'left' | 'right' | 'center',
          label: string,
          keyHint: string,
          isActive: boolean,
          flash: number
        ) => (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              engineRef.current?.triggerWorkoutAction(side === 'center' ? undefined : side);
            }}
            className={`relative flex items-center justify-center rounded-full touch-none transition-transform active:scale-95 ${
              side === 'center' ? 'h-24 w-24' : 'h-22 w-22 sm:h-24 sm:w-24'
            } ${
              flash > 0.1
                ? 'bg-emerald-900/80 border-2 border-emerald-300 shadow-[0_0_20px_rgba(52,211,153,0.55)]'
                : isActive
                  ? 'bg-stone-900/95 border-2 border-amber-400/90 shadow-[0_0_16px_rgba(251,191,36,0.3)]'
                  : 'bg-stone-900/65 border border-stone-700/80 opacity-60'
            }`}
          >
            <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full pointer-events-none">
              {/* Target sweet-spot ring (r = 28) */}
              <circle
                cx="50"
                cy="50"
                r="28"
                fill="none"
                stroke={isActive ? (inPerfect ? '#fde68a' : inSweet ? '#34d399' : 'rgba(251,191,36,0.45)') : 'rgba(120,113,108,0.35)'}
                strokeWidth={isActive && inSweet ? '4' : '2.5'}
              />
              {/* Shrinking timing ring */}
              {isActive && (
                <circle
                  cx="50"
                  cy="50"
                  r={shrinkR}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              )}
            </svg>
            <div className="relative z-10 flex flex-col items-center leading-tight pointer-events-none">
              <span className={`font-display text-lg font-bold tracking-wider ${isActive ? 'text-amber-100' : 'text-stone-400'}`}>
                {label}
              </span>
              <span className="font-mono-nums text-[10px] text-amber-300/80 mt-0.5">{keyHint}</span>
            </div>
          </button>
        );

        return (
          <div
            className="pointer-events-auto absolute left-1/2 -translate-x-1/2 z-30 w-[min(90vw,400px)] rounded-xl border border-amber-300/45 bg-stone-950/92 px-3.5 py-2.5 shadow-2xl"
            style={{ bottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div>
                <div className="font-display text-base sm:text-lg font-bold tracking-wide text-amber-100 leading-none">
                  {w.title}
                </div>
                <div className="text-[11px] text-emerald-400 font-semibold mt-0.5">
                  Reward: {w.rewardText}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="font-mono-nums text-xs font-bold text-amber-200 bg-stone-900 border border-stone-700 px-2 py-1 rounded">
                  {w.repsDone}/{w.targetReps}
                </div>
                <button
                  type="button"
                  onClick={() => engineRef.current?.cancelGymWorkout()}
                  className="rounded border border-stone-600 bg-stone-800 hover:bg-stone-700 px-2.5 py-1 text-[11px] font-semibold text-stone-200"
                >
                  Stop
                </button>
              </div>
            </div>

            {w.mode === 'alternating_circles' ? (
              <div className="flex items-center justify-center gap-4 my-2">
                {renderCirclePad('left', 'LEFT', 'J / A', w.activeHand === 'left', w.leftFlash)}
                <div className="flex flex-col items-center justify-center min-w-[92px] text-center">
                  <div className="text-[10px] uppercase tracking-widest text-stone-400">Next Punch</div>
                  <div className="font-display text-sm font-bold tracking-wide text-amber-200 mt-0.5">
                    {w.nextStrikeLabel}
                  </div>
                  {w.streak >= 2 && (
                    <div className="font-mono-nums text-[11px] font-bold text-emerald-400 mt-1">
                      {w.streak}x STREAK
                    </div>
                  )}
                </div>
                {renderCirclePad('right', 'RIGHT', 'K / D', w.activeHand === 'right', w.rightFlash)}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center my-2">
                {renderCirclePad('center', w.nextStrikeLabel, 'TAP / SPACE', true, w.leftFlash)}
              </div>
            )}

            <div
              className={`text-xs font-semibold text-center mt-1 ${
                w.feedbackTone === 'perfect'
                  ? 'text-amber-300'
                  : w.feedbackTone === 'good'
                    ? 'text-emerald-400'
                    : w.feedbackTone === 'miss'
                      ? 'text-red-400'
                      : 'text-stone-300'
              }`}
            >
              {w.feedback}
            </div>
          </div>
        );
      })()}

      {/* Context Interaction Prompt (Bottom Center — clear of top-left bars & corner buttons) */}
      {!hudHidden && !hud.activeWorkout && hud.interactionLabel && !menu && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-30"
          style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            onClick={() => engineRef.current?.triggerInteraction()}
            className="pointer-events-auto rounded-full border border-amber-300/60 bg-stone-950/92 px-4 py-2 text-xs sm:text-sm font-bold tracking-wide text-amber-100 shadow-lg hover:bg-stone-800 active:scale-95 transition-transform whitespace-nowrap"
          >
            {hud.interactionLabel} <span className="text-amber-300/80 font-mono-nums ml-1">[E]</span>
          </button>
        </div>
      )}

      {/* Bottom-Left: Virtual Multitouch Joystick */}
      {!hudHidden && !hud.activeWorkout && (
        <div
          ref={joystickRef}
          onPointerDown={(e) => {
            if (joystickPointerRef.current !== null) return;
            joystickPointerRef.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            updateJoystick(e.clientX, e.clientY);
            e.preventDefault();
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== joystickPointerRef.current) return;
            updateJoystick(e.clientX, e.clientY);
            e.preventDefault();
          }}
          onPointerUp={(e) => {
            if (e.pointerId === joystickPointerRef.current) resetJoystick();
          }}
          onPointerCancel={(e) => {
            if (e.pointerId === joystickPointerRef.current) resetJoystick();
          }}
          onLostPointerCapture={resetJoystick}
          className="absolute z-30 flex h-24 w-24 sm:h-28 sm:w-28 items-center justify-center rounded-full border border-amber-200/35 bg-stone-950/60 touch-none"
          style={{
            bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
            left: 'max(0.75rem, env(safe-area-inset-left))',
          }}
        >
          <div
            ref={knobRef}
            className="h-10 w-10 sm:h-11 sm:w-11 rounded-full border border-amber-100/60 bg-amber-100/35 pointer-events-none"
          />
        </div>
      )}

      {/* Bottom-Right: Circular Thumb-Arc Controls (Run drags camera too; Jump only outside fights) */}
      {!hudHidden && !hud.activeWorkout && (
        <div
          className="pointer-events-none absolute z-30 h-[142px] w-[184px] sm:h-[158px] sm:w-[204px]"
          style={{
            bottom: 'max(0.75rem, env(safe-area-inset-bottom))',
            right: 'max(0.75rem, env(safe-area-inset-right))',
          }}
        >
          {/* Jump Circle (Only outside fights in city free-roam) */}
          {!hud.inFight && hud.gameMode === 'city' && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                engineRef.current?.triggerJump();
              }}
              className="pointer-events-auto absolute right-[130px] sm:right-[144px] bottom-2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border-2 border-sky-400/70 bg-sky-900/90 text-[11px] font-bold tracking-wide text-amber-50 shadow-lg hover:bg-sky-800 active:scale-95 transition-transform touch-none"
            >
              Jump
            </button>
          )}

          {/* Block Circle */}
          <button
            type="button"
            onClick={() => engineRef.current?.triggerBlock(true)}
            className="pointer-events-auto absolute right-[74px] sm:right-[82px] bottom-1 flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full border-2 border-stone-400/50 bg-stone-800/92 text-[11px] font-bold tracking-wide text-stone-100 shadow-lg hover:bg-stone-700 active:scale-95 transition-transform touch-none"
          >
            Block
          </button>

          {/* Dodge Circle */}
          <button
            type="button"
            onClick={() => engineRef.current?.triggerDodge()}
            className="pointer-events-auto absolute right-[68px] sm:right-[76px] bottom-[60px] sm:bottom-[68px] flex h-12 w-12 sm:h-13 sm:w-13 items-center justify-center rounded-full border-2 border-stone-400/50 bg-stone-800/92 text-[11px] font-bold tracking-wide text-stone-100 shadow-lg hover:bg-stone-700 active:scale-95 transition-transform touch-none"
          >
            Dodge
          </button>

          {/* Run + Camera Orbit Circle (Hold to Sprint, Drag to Look Around) */}
          <button
            type="button"
            title="Hold to Run · Drag to Orbit Camera"
            onPointerDown={(e) => {
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // ignore
              }
              runPointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
              setRunHeld(true);
              engineRef.current?.setSprinting(true);
            }}
            onPointerMove={(e) => {
              if (!runPointerRef.current || runPointerRef.current.id !== e.pointerId) return;
              const dx = e.clientX - runPointerRef.current.x;
              const dy = e.clientY - runPointerRef.current.y;
              runPointerRef.current.x = e.clientX;
              runPointerRef.current.y = e.clientY;
              engineRef.current?.orbitCameraBy(dx, dy);
              e.preventDefault();
            }}
            onPointerUp={(e) => {
              if (runPointerRef.current?.id === e.pointerId) {
                runPointerRef.current = null;
                setRunHeld(false);
                engineRef.current?.setSprinting(false);
              }
            }}
            onPointerCancel={(e) => {
              if (runPointerRef.current?.id === e.pointerId) {
                runPointerRef.current = null;
                setRunHeld(false);
                engineRef.current?.setSprinting(false);
              }
            }}
            onLostPointerCapture={() => {
              runPointerRef.current = null;
              setRunHeld(false);
              engineRef.current?.setSprinting(false);
            }}
            className={`pointer-events-auto absolute right-1 bottom-[74px] sm:bottom-[82px] flex h-14 w-14 sm:h-[60px] sm:w-[60px] flex-col items-center justify-center rounded-full border-2 shadow-lg touch-none transition-transform active:scale-95 ${
              runHeld
                ? 'border-amber-200 bg-amber-500 text-stone-950 shadow-[0_0_16px_rgba(251,191,36,0.5)]'
                : 'border-amber-300/75 bg-amber-800/92 text-amber-50 hover:bg-amber-700'
            }`}
          >
            <span className="text-xs font-extrabold leading-none">Run</span>
            <span className={`text-[8px] font-semibold uppercase tracking-wider mt-0.5 ${runHeld ? 'text-stone-900' : 'text-amber-200/85'}`}>
              Cam
            </span>
          </button>

          {/* Primary Punch Circle */}
          <button
            type="button"
            onClick={() => engineRef.current?.playerAttack('punch')}
            className="pointer-events-auto absolute right-0 bottom-0 flex h-16 w-16 sm:h-[70px] sm:w-[70px] items-center justify-center rounded-full border-2 border-red-400/75 bg-red-900/92 text-xs sm:text-sm font-extrabold tracking-wide text-amber-50 shadow-xl hover:bg-red-800 active:scale-95 transition-transform touch-none"
          >
            Punch
          </button>
        </div>
      )}

      {/* Modal Menus (Horizontal-Optimized Grid & Viewport Height) */}
      {menu && (
        <div
          className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-3 sm:p-4"
          onClick={() => openMenu(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              menu === 'map' ? 'max-w-3xl' : 'max-w-lg'
            } max-h-[90dvh] overflow-y-auto rounded-xl border-2 border-red-800 bg-stone-950 p-4 sm:p-5 text-stone-100 shadow-2xl`}
          >
            <div className="flex items-center justify-between border-b border-stone-800 pb-3 mb-4">
              <h2 className="font-display text-2xl font-bold tracking-wide text-amber-100 flex items-center gap-2">
                {menu === 'map' && <Compass className="w-5 h-5 text-amber-300" />}
                {menu === 'player' && 'Street Code — Player'}
                {menu === 'map' && 'City Street Atlas — East Main & Linden Heights'}
                {menu === 'gym' && 'City Gym — Coach Mickey'}
                {menu === 'shop' && 'Greaser Threads'}
                {menu === 'diner' && 'Rocket Diner'}
                {menu === 'grill' && 'Prime Cut Grill'}
                {menu === 'arena' && 'Underground Fight Club'}
              </h2>
              <button
                type="button"
                aria-label="Close Menu"
                onClick={() => openMenu(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-stone-700 bg-stone-900 text-stone-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* INTERACTIVE CITY MAP MODAL */}
            {menu === 'map' && (() => {
              const selectedLoc = locations.find((l) => l.id === selectedMapId) || locations[0];
              const selectedMarker = hud.compassMarkers.find((m) => m.id === selectedLoc.id);
              const headingDeg = (hud.compassHeading * 180) / Math.PI;
              const venueNotes: Record<LocationDef['id'], string> = {
                gym: '4 interactive 3D workout stations, free water cooler & Coach Mickey.',
                grill: 'Walk-in steakhouse restoring Health, Stamina, Strength & Defense.',
                diner: 'Walk-in retro diner with comfort food (+Drive), stools & jukebox.',
                shop: 'Walk-in clothier with 1950s leather jackets & denim outfits.',
                arena: '5-tier Underground Fight Club with big cash prizes.',
              };

              return (
                <div className="grid grid-cols-1 sm:grid-cols-[1.25fr_1fr] gap-4 items-stretch">
                  {/* Left: Full 2D Interactive City Atlas */}
                  <div className="flex flex-col items-center justify-center rounded-lg border border-stone-800 bg-stone-900/90 p-2.5">
                    <svg
                      viewBox="-78 -80 124 160"
                      className="w-full max-h-[58dvh] sm:max-h-[66dvh] rounded border border-amber-200/20 bg-[#1a1815]"
                    >
                      {/* Neighborhood District Zones */}
                      <rect x="-75" y="-78" width="45" height="156" fill="#1e281d" opacity="0.65" />
                      {neighborhoods.map((n, idx) => (
                        <g key={n.name}>
                          <rect
                            x="-30"
                            y={n.minZ}
                            width="72"
                            height={n.maxZ - n.minZ}
                            fill={idx % 2 === 0 ? '#231f1b' : '#1d1a17'}
                            opacity="0.7"
                          />
                          <text
                            x="39"
                            y={n.minZ + 6}
                            textAnchor="end"
                            fill="#78716c"
                            fontSize="3.4"
                            fontWeight="700"
                            letterSpacing="0.5"
                          >
                            {n.name}
                          </text>
                        </g>
                      ))}
                      <text
                        x="-52.5"
                        y="-70"
                        textAnchor="middle"
                        fill="#6b8e67"
                        fontSize="3.4"
                        fontWeight="700"
                        letterSpacing="0.5"
                      >
                        {suburb.name}
                      </text>

                      {/* Main Road & Linden Lane */}
                      <rect x="-7" y="-78" width="14" height="156" fill="#2e2d2b" />
                      <line x1="0" y1="-76" x2="0" y2="76" stroke="#c89d4c" strokeWidth="0.6" strokeDasharray="3 3" opacity="0.7" />
                      <rect x={LANE_X - 3} y="-78" width="6" height="156" fill="#2e2d2b" />
                      <line x1={LANE_X} y1="-76" x2={LANE_X} y2="76" stroke="#c89d4c" strokeWidth="0.45" strokeDasharray="2.5 2.5" opacity="0.55" />

                      {/* Cross Streets */}
                      {crossStreets.map((cs) => (
                        <g key={cs.name}>
                          <rect x="-75" y={cs.z - 2.8} width="117" height="5.6" fill="#2e2d2b" />
                          <text x="-18" y={cs.z + 1.1} textAnchor="middle" fill="#a8a29e" fontSize="2.7" fontWeight="600">
                            {cs.name}
                          </text>
                        </g>
                      ))}

                      {/* Street Labels */}
                      <text x="0" y="68" textAnchor="middle" fill="#d6d3d1" fontSize="3.2" fontWeight="700" opacity="0.55">
                        EAST MAIN
                      </text>
                      <text x={LANE_X} y="68" textAnchor="middle" fill="#d6d3d1" fontSize="2.8" fontWeight="700" opacity="0.55">
                        LINDEN
                      </text>

                      {/* Target Bearing Line from Player to Selected Landmark */}
                      <line
                        x1={hud.playerPos.x}
                        y1={hud.playerPos.z}
                        x2={selectedLoc.x}
                        y2={selectedLoc.z}
                        stroke="#fbbf24"
                        strokeWidth="0.9"
                        strokeDasharray="2.2 1.8"
                        opacity="0.85"
                      />

                      {/* Interactive Street Benches */}
                      {hud.mapBlips
                        .filter((b) => b.kind === 'bench')
                        .map((b, i) => (
                          <rect
                            key={`b_${i}`}
                            x={b.x - 1.3}
                            y={b.z - 1.3}
                            width="2.6"
                            height="2.6"
                            rx="0.5"
                            fill="#d97706"
                            stroke="#fef3c7"
                            strokeWidth="0.35"
                          />
                        ))}

                      {/* Key Landmarks */}
                      {locations.map((loc) => {
                        const active = loc.id === selectedLoc.id;
                        return (
                          <g
                            key={loc.id}
                            className="cursor-pointer"
                            onClick={() => setSelectedMapId(loc.id)}
                          >
                            <rect
                              x={loc.x - loc.w / 2}
                              y={loc.z - loc.d / 2}
                              width={loc.w}
                              height={loc.d}
                              rx="1.5"
                              fill={loc.color}
                              stroke={active ? '#fde68a' : '#e7e5e4'}
                              strokeWidth={active ? '1.3' : '0.5'}
                            />
                            <text
                              x={loc.x}
                              y={loc.z + 1.5}
                              textAnchor="middle"
                              fontSize="6.5"
                            >
                              {loc.icon}
                            </text>
                            <text
                              x={loc.x}
                              y={loc.z + loc.d / 2 + 4}
                              textAnchor="middle"
                              fill={active ? '#fde68a' : '#e7e5e4'}
                              fontSize="3.3"
                              fontWeight="700"
                            >
                              {loc.name}
                            </text>
                          </g>
                        );
                      })}

                      {/* Live Gang Rivals & Police */}
                      {hud.mapBlips
                        .filter((b) => b.kind === 'enemy' || b.kind === 'police')
                        .map((b, i) => (
                          <circle
                            key={`u_${i}`}
                            cx={b.x}
                            cy={b.z}
                            r="1.6"
                            fill={b.kind === 'police' ? '#38bdf8' : '#ef4444'}
                            stroke="#0c0a09"
                            strokeWidth="0.5"
                          />
                        ))}

                      {/* Player Live Position & Camera Heading Arrow */}
                      <g transform={`translate(${hud.playerPos.x}, ${hud.playerPos.z}) rotate(${headingDeg})`}>
                        <circle r="3.6" fill="rgba(52, 211, 153, 0.25)" />
                        <polygon points="0,-4.2 3,3.2 0,1.4 -3,3.2" fill="#34d399" stroke="#052e16" strokeWidth="0.6" />
                      </g>

                      {/* North Indicator */}
                      <g transform="translate(34, -71)">
                        <circle r="4.5" fill="#7f1d1d" stroke="#fde68a" strokeWidth="0.6" />
                        <text y="1.6" textAnchor="middle" fill="#fef3c7" fontSize="4.8" fontWeight="800">
                          N
                        </text>
                      </g>
                    </svg>
                  </div>

                  {/* Right: Landmark Directory, Distance & Heading Helper */}
                  <div className="flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs text-stone-400 border-b border-stone-800 pb-2">
                        <span>Current Area: <strong className="text-amber-200">{hud.neighborhood}</strong></span>
                        <span className="font-mono-nums">
                          {Math.round(hud.playerPos.x)}, {Math.round(-hud.playerPos.z)}
                        </span>
                      </div>

                      {/* Selected Landmark Spotlight */}
                      <div className="rounded-lg border border-amber-300/35 bg-stone-900/95 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-display text-lg font-bold text-amber-100 leading-tight">
                            {selectedLoc.icon} {selectedLoc.name}
                          </div>
                          {selectedMarker && (
                            <span className="font-mono-nums text-xs font-bold text-amber-300 whitespace-nowrap">
                              {selectedMarker.near ? 'HERE' : `${selectedMarker.feet} ft ${selectedMarker.direction}`}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stone-300 leading-relaxed">
                          {venueNotes[selectedLoc.id]}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            engineRef.current?.pointCameraAt(selectedLoc.x, selectedLoc.z);
                            openMenu(null);
                            showMessage(`FACING ${selectedLoc.name} (${selectedMarker ? `${selectedMarker.feet} FT ${selectedMarker.direction}` : ''})`, 2600);
                          }}
                          className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-amber-300/60 bg-amber-900/60 hover:bg-amber-800 py-2 px-3 text-xs font-bold text-amber-100 transition-colors"
                        >
                          <Navigation className="w-3.5 h-3.5" />
                          Face {selectedLoc.name}
                        </button>
                      </div>

                      {/* All Locations Quick Selector */}
                      <div className="space-y-1">
                        {locations.map((loc) => {
                          const m = hud.compassMarkers.find((cm) => cm.id === loc.id);
                          const isSel = loc.id === selectedLoc.id;
                          return (
                            <button
                              key={loc.id}
                              type="button"
                              onClick={() => setSelectedMapId(loc.id)}
                              className={`w-full flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                                isSel
                                  ? 'border-amber-300/70 bg-stone-800 text-amber-100'
                                  : 'border-stone-800 bg-stone-900/70 text-stone-300 hover:bg-stone-800/80'
                              }`}
                            >
                              <span className="font-semibold truncate">
                                {loc.icon} {loc.name}
                              </span>
                              <span className="font-mono-nums text-[11px] text-stone-400 whitespace-nowrap ml-2">
                                {m ? (m.near ? 'Near' : `${m.feet} ft ${m.direction.slice(0, 2)}`) : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Clean Unboxed Map Legend */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone-800 pt-2 text-[11px] text-stone-400">
                      <span className="text-emerald-400 font-semibold">▲ You</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-amber-400">■ Bench</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-red-400">● Rival</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-400">● Police</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* PLAYER MENU */}
            {menu === 'player' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm font-mono-nums border-b border-stone-800 pb-4">
                  <div className="text-stone-400">Cash</div>
                  <div className="text-right font-bold text-emerald-400">${Math.floor(p.cash)}</div>
                  <div className="text-stone-400">Reputation</div>
                  <div className="text-right">{p.reputation}</div>
                  <div className="text-stone-400">Wanted Level</div>
                  <div className="text-right text-red-400">{wantedStars} / 5</div>
                  <div className="text-stone-400">Arena Rank</div>
                  <div className="text-right text-amber-300">{arenaTiers[p.arenaRank].name}</div>
                  <div className="text-stone-400">Arena Wins</div>
                  <div className="text-right">{p.wins}</div>
                  <div className="text-stone-400">Gym Sessions</div>
                  <div className="text-right text-emerald-300">{p.gymSessions}</div>
                  <div className="text-stone-400">Strength</div>
                  <div className="text-right">{p.strength}</div>
                  <div className="text-stone-400">Defense</div>
                  <div className="text-right">{p.defense}</div>
                  <div className="text-stone-400">Speed</div>
                  <div className="text-right">{p.speed.toFixed(2)}</div>
                  <div className="text-stone-400">Health</div>
                  <div className="text-right">
                    {Math.floor(p.health)} / {p.maxHealth}
                  </div>
                  <div className="text-stone-400">Stamina</div>
                  <div className="text-right">
                    {Math.floor(p.stamina)} / {p.maxStamina}
                  </div>
                  <div className="text-stone-400">Drive &amp; Motivation</div>
                  <div className={`text-right font-bold ${driveTextColor}`}>
                    {Math.round(drivePct)}% · {driveLabel}
                  </div>
                </div>

                <div className="text-xs text-stone-400 leading-relaxed">
                  Move: WASD / Arrows or Joystick · Run: Hold Shift / Run · Jump (out of combat): F · Drag screen to orbit camera · Punch: Space / J · Block: L · Dodge: C · Interact/Train: E
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openMenu('gym')}
                    className="flex items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2.5 px-4 text-sm font-semibold"
                  >
                    <Dumbbell className="w-4 h-4 text-emerald-400" />
                    City Gym & Coaching
                  </button>
                  <button
                    type="button"
                    onClick={() => openMenu('grill')}
                    className="flex items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2.5 px-4 text-sm font-semibold"
                  >
                    <Flame className="w-4 h-4 text-emerald-400" />
                    Prime Cut Grill (Steaks &amp; Protein)
                  </button>
                  <button
                    type="button"
                    onClick={() => openMenu('diner')}
                    className="flex items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2.5 px-4 text-sm font-semibold"
                  >
                    <Utensils className="w-4 h-4 text-pink-400" />
                    Rocket Diner (Comfort Treats)
                  </button>
                  <button
                    type="button"
                    onClick={() => openMenu('shop')}
                    className="flex items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2.5 px-4 text-sm font-semibold"
                  >
                    <Shirt className="w-4 h-4 text-sky-400" />
                    Greaser Clothing
                  </button>
                  <button
                    type="button"
                    onClick={() => openMenu('arena')}
                    className="flex items-center justify-center gap-2 rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2.5 px-4 text-sm font-semibold"
                  >
                    <Swords className="w-4 h-4 text-red-400" />
                    Underground Arena
                  </button>
                </div>
              </div>
            )}

            {/* CITY GYM MENU */}
            {menu === 'gym' && (
              <div className="space-y-4">
                <p className="text-sm text-stone-300">
                  Walk inside the City Gym to train for free on the Heavy Bag, Bench Press, Speed Bag, and Jump Rope — or pay Coach Mickey for instant personal coaching.
                </p>

                <div>
                  <div className="text-xs font-semibold text-emerald-400 uppercase tracking-wider mb-2">
                    3D Equipment Stations (Free · Uses Stamina)
                  </div>
                  <div className="space-y-1.5">
                    {GYM_STATION_GUIDE.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/90 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-stone-100">{st.name}</div>
                          <div className="text-stone-400">{st.train}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            openMenu(null);
                            engineRef.current?.startGymWorkout(st.id);
                          }}
                          className="rounded border border-emerald-500/40 bg-emerald-900/60 hover:bg-emerald-800 px-2.5 py-1.5 font-semibold text-emerald-100 whitespace-nowrap"
                        >
                          Train ({st.cost} Stm)
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider mb-2">
                    Coach Mickey&apos;s Instant Upgrades · Cash: ${Math.floor(p.cash)}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      { name: 'Strength +1', cost: 300, key: 'strength' as const },
                      { name: 'Defense +1', cost: 350, key: 'defense' as const },
                      { name: 'Speed +0.25', cost: 400, key: 'speed' as const },
                      { name: 'Max Health +15', cost: 500, key: 'maxHealth' as const },
                      { name: 'Max Stamina +15', cost: 400, key: 'maxStamina' as const },
                    ].map((u) => (
                      <button
                        key={u.key}
                        type="button"
                        onClick={() => engineRef.current?.buyGymUpgrade(u.key, u.cost, u.name)}
                        className="flex items-center justify-between rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 px-4 py-2.5 text-sm font-semibold"
                      >
                        <span>{u.name}</span>
                        <span className="font-mono-nums text-emerald-400">${u.cost}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => openMenu('player')}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2 text-sm font-semibold text-stone-300"
                >
                  Back
                </button>
              </div>
            )}

            {/* CLOTHING SHOP */}
            {menu === 'shop' && (
              <div className="space-y-3">
                <p className="text-sm text-stone-300">
                  1950s Street Style · Cash: <span className="text-emerald-400 font-mono-nums font-bold">${Math.floor(p.cash)}</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {outfits.map((o, idx) => {
                    const owned = hud.ownedOutfits.includes(idx);
                    const equipped = idx === p.outfit;
                    return (
                      <button
                        key={o.name}
                        type="button"
                        onClick={() => engineRef.current?.buyOrEquipOutfit(idx)}
                        className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm font-semibold ${
                          equipped
                            ? 'border-amber-400 bg-amber-950/50 text-amber-100'
                            : 'border-stone-700 bg-stone-900 hover:bg-stone-800'
                        }`}
                      >
                        <span>{o.name}</span>
                        <span className="font-mono-nums text-xs">
                          {equipped ? 'Equipped' : owned ? 'Owned' : `$${o.cost}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => openMenu('player')}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2 text-sm font-semibold text-stone-300"
                >
                  Back
                </button>
              </div>
            )}

            {/* ROCKET DINER (Junk Food: -Stamina, +Drive) */}
            {menu === 'diner' && (
              <div className="space-y-3">
                <p className="text-sm text-stone-300">
                  Greasy classics &amp; shakes. Heavy on stamina, but fires up your <span className="text-fuchsia-300 font-semibold">Drive</span> to train and fight. · Cash:{' '}
                  <span className="text-emerald-400 font-mono-nums font-bold">${Math.floor(p.cash)}</span>
                </p>
                <div className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/70 px-3 py-2 text-xs font-mono-nums">
                  <span className="text-stone-400">
                    Drive: <span className={`font-bold ${driveTextColor}`}>{Math.round(drivePct)}% ({driveLabel})</span>
                  </span>
                  <span className="text-stone-400">
                    Stamina: <span className="text-amber-300 font-bold">{Math.floor(p.stamina)}/{p.maxStamina}</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { name: 'Cherry Pie à la Mode', desc: '+10 HP · -12 Stamina · +22 Drive', cost: 14, h: 10, s: -12, d: 22, heat: 0 },
                    { name: 'Thick Chocolate Shake', desc: '-15 Stamina · +26 Drive', cost: 12, h: 0, s: -15, d: 26, heat: 0 },
                    { name: 'Bacon Burger & Fries', desc: '+15 HP · -22 Stamina · +32 Drive', cost: 18, h: 15, s: -22, d: 32, heat: 0 },
                    { name: 'Greasy Spoon Feast', desc: '+25 HP · -28 Stamina · +45 Drive · -10 Heat', cost: 32, h: 25, s: -28, d: 45, heat: 10 },
                  ].map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() =>
                        engineRef.current?.buyDinerItem(item.name, item.cost, item.h, item.s, item.d, item.heat)
                      }
                      className="flex items-center justify-between rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 px-4 py-2.5 text-left"
                    >
                      <div>
                        <div className="text-sm font-semibold">{item.name}</div>
                        <div className="text-xs text-stone-400">{item.desc}</div>
                      </div>
                      <span className="font-mono-nums text-sm font-bold text-emerald-400">${item.cost}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => openMenu(null)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2 text-sm font-semibold text-stone-300"
                >
                  Close
                </button>
              </div>
            )}

            {/* PRIME CUT GRILL (Healthy Food: Health, Stamina & Strength/Defense) */}
            {menu === 'grill' && (
              <div className="space-y-3">
                <p className="text-sm text-stone-300">
                  Charbroiled steaks, clean protein &amp; greens. Restores health and stamina while building real street muscle. · Cash:{' '}
                  <span className="text-emerald-400 font-mono-nums font-bold">${Math.floor(p.cash)}</span>
                </p>
                <div className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/70 px-3 py-2 text-xs font-mono-nums">
                  <span className="text-stone-400">
                    HP: <span className="text-emerald-400 font-bold">{Math.floor(p.health)}/{p.maxHealth}</span>
                  </span>
                  <span className="text-stone-400">
                    Stamina: <span className="text-amber-300 font-bold">{Math.floor(p.stamina)}/{p.maxStamina}</span>
                  </span>
                  <span className="text-stone-400">
                    STR <span className="text-stone-100 font-bold">{p.strength}</span> · DEF <span className="text-stone-100 font-bold">{p.defense}</span>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { name: 'Green Recovery Shake', desc: '+20 HP · +60 Stamina', cost: 18, h: 20, s: 60, str: 0, def: 0, d: 0 },
                    { name: 'Grilled Chicken & Rice', desc: '+40 HP · +45 Stamina · +5 Drive', cost: 28, h: 40, s: 45, str: 0, def: 0, d: 5 },
                    { name: 'Wild Salmon & Greens', desc: '+45 HP · +40 Stamina · +1 Defense', cost: 42, h: 45, s: 40, str: 0, def: 1, d: 0 },
                    { name: 'Prime Ribeye Steak & Eggs', desc: '+55 HP · +35 Stamina · +1 Strength', cost: 55, h: 55, s: 35, str: 1, def: 0, d: 0 },
                  ].map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      onClick={() =>
                        engineRef.current?.buyGrillItem(
                          item.name,
                          item.cost,
                          item.h,
                          item.s,
                          item.str,
                          item.def,
                          item.d
                        )
                      }
                      className="flex items-center justify-between rounded-lg border border-emerald-900/60 bg-stone-900 hover:bg-stone-800 px-4 py-2.5 text-left"
                    >
                      <div>
                        <div className="text-sm font-semibold text-emerald-100">{item.name}</div>
                        <div className="text-xs text-stone-400">{item.desc}</div>
                      </div>
                      <span className="font-mono-nums text-sm font-bold text-emerald-400">${item.cost}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => openMenu(null)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2 text-sm font-semibold text-stone-300"
                >
                  Close
                </button>
              </div>
            )}

            {/* ARENA MENU */}
            {menu === 'arena' && (
              <div className="space-y-3">
                <p className="text-sm text-stone-300">
                  Win fights. Collect prize money. Career Wins: {p.wins} · Rank: {arenaTiers[p.arenaRank].name}
                </p>
                <div className="grid grid-cols-1 gap-2">
                  {arenaTiers.map((tier, idx) => {
                    const unlocked = idx <= p.arenaRank;
                    return (
                      <button
                        key={tier.name}
                        type="button"
                        disabled={!unlocked}
                        onClick={() => {
                          if (!unlocked) return;
                          openMenu(null);
                          engineRef.current?.startArena(idx);
                        }}
                        className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm font-semibold ${
                          unlocked
                            ? 'border-red-700/60 bg-stone-900 hover:bg-red-950/60 text-stone-100'
                            : 'border-stone-800 bg-stone-900/40 text-stone-500 cursor-not-allowed'
                        }`}
                      >
                        <span>
                          {unlocked ? `Fight: ${tier.name}` : `Locked: ${tier.name}`}
                        </span>
                        <span className="font-mono-nums text-amber-300">${tier.prize}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => openMenu('player')}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 hover:bg-stone-800 py-2 text-sm font-semibold text-stone-300"
                >
                  Back
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
