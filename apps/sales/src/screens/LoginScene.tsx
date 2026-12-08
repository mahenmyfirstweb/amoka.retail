/** Bright, happy picture for the top of the login screen: sky, sun, clouds, bubbles and a leafy branch. */
export function LoginScene() {
  const bubbles = [
    { x: 8, y: 62, r: 10, d: 0 }, { x: 22, y: 30, r: 6, d: 1.2 }, { x: 78, y: 70, r: 12, d: 0.6 },
    { x: 90, y: 40, r: 7, d: 2 }, { x: 55, y: 18, r: 5, d: 1.6 }, { x: 64, y: 55, r: 8, d: 2.6 }, { x: 35, y: 75, r: 6, d: 0.3 },
  ];
  const leaves = [
    { x: 40, y: 28, a: -35, s: 1 }, { x: 78, y: 18, a: 25, s: 0.9 }, { x: 108, y: 44, a: -10, s: 1.1 },
    { x: 140, y: 30, a: 35, s: 0.85 }, { x: 62, y: 62, a: -60, s: 0.95 }, { x: 170, y: 58, a: 5, s: 0.8 }, { x: 22, y: 70, a: -80, s: 0.9 },
  ];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[46vh] min-h-[300px] overflow-hidden" aria-hidden>
      {/* sky */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#36b6ef] via-[#8fd8fb] to-[#e9f8ff]" />
      {/* sun + rays */}
      <div className="login-rays absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[conic-gradient(from_0deg,rgba(255,255,255,0.35)_0deg,transparent_15deg,rgba(255,255,255,0.35)_30deg,transparent_45deg,rgba(255,255,255,0.35)_60deg,transparent_75deg,rgba(255,255,255,0.35)_90deg,transparent_105deg,rgba(255,255,255,0.35)_120deg,transparent_135deg,rgba(255,255,255,0.35)_150deg,transparent_165deg,rgba(255,255,255,0.35)_180deg,transparent_195deg,rgba(255,255,255,0.35)_210deg,transparent_225deg,rgba(255,255,255,0.35)_240deg,transparent_255deg,rgba(255,255,255,0.35)_270deg,transparent_285deg,rgba(255,255,255,0.35)_300deg,transparent_315deg,rgba(255,255,255,0.35)_330deg,transparent_345deg)]" />
      <div className="absolute right-6 top-8 h-20 w-20 rounded-full bg-gradient-to-br from-[#fff7b0] to-[#ffc94d] shadow-[0_0_60px_25px_rgba(255,214,90,0.65)]" />
      {/* clouds */}
      <svg className="login-cloud absolute left-[8%] top-[34%] w-48 opacity-95" viewBox="0 0 200 80"><Cloud /></svg>
      <svg className="login-cloud-slow absolute right-[2%] top-[52%] w-40 opacity-90" viewBox="0 0 200 80"><Cloud /></svg>
      <svg className="login-cloud absolute left-[45%] top-[12%] w-28 opacity-80" viewBox="0 0 200 80"><Cloud /></svg>
      {/* bubbles */}
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        {bubbles.map((b, i) => (
          <circle key={i} className="login-bubble" style={{ animationDelay: `${b.d}s` }} cx={b.x} cy={b.y} r={b.r / 3}
            fill="rgba(255,255,255,0.25)" stroke="rgba(255,255,255,0.9)" strokeWidth="0.35" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {/* leafy branch */}
      <svg className="login-branch absolute -left-6 -top-4 w-60" viewBox="0 0 220 120">
        <defs>
          <linearGradient id="leaf" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#b8f05a" /><stop offset="1" stopColor="#3fa52f" /></linearGradient>
        </defs>
        <path d="M-10 10 C 50 30, 110 30, 200 62" stroke="#7a5a32" strokeWidth="4" fill="none" strokeLinecap="round" />
        {leaves.map((l, i) => (
          <g key={i} transform={`translate(${l.x} ${l.y}) rotate(${l.a}) scale(${l.s})`}>
            <path d="M0 0 C 12 -14, 34 -14, 46 0 C 34 14, 12 14, 0 0 Z" fill="url(#leaf)" />
            <path d="M2 0 L 44 0" stroke="#2f7d22" strokeWidth="1" opacity="0.6" />
          </g>
        ))}
      </svg>
      {/* soft wave into the white form */}
      <svg className="absolute -bottom-px left-0 w-full" viewBox="0 0 400 60" preserveAspectRatio="none">
        <path d="M0 30 C 80 60, 160 0, 240 22 C 310 42, 360 30, 400 18 L 400 60 L 0 60 Z" fill="#ffffff" />
      </svg>
    </div>
  );
}

function Cloud() {
  return (
    <g fill="#ffffff">
      <ellipse cx="60" cy="52" rx="48" ry="22" />
      <ellipse cx="100" cy="36" rx="38" ry="30" />
      <ellipse cx="140" cy="50" rx="44" ry="24" />
      <ellipse cx="100" cy="58" rx="70" ry="18" />
    </g>
  );
}
