import type { Motif } from "../model.ts";

const colors = {
  gold: "#ffd99a",
  frost: "#8ccadd",
  shade: "#11111e",
};

const defs = `
  <radialGradient id="bronze" cx="53%" cy="23%" r="78%">
    <stop stop-color="#fff1ae"/><stop offset=".24" stop-color="#d09b50"/>
    <stop offset=".55" stop-color="#71401e"/><stop offset=".75" stop-color="#e0a85c"/>
    <stop offset="1" stop-color="#25160f"/>
  </radialGradient>
  <radialGradient id="label" cx="32%" cy="22%" r="82%">
    <stop stop-color="#432919"/><stop offset="1" stop-color="#100d13"/>
  </radialGradient>
  <radialGradient id="ocean" cx="24%" cy="25%" r="80%">
    <stop stop-color="#91dff6"/><stop offset=".2" stop-color="#427eaa"/>
    <stop offset=".48" stop-color="#162e54"/><stop offset=".78" stop-color="#070d20"/>
    <stop offset="1" stop-color="#030410"/>
  </radialGradient>
  <linearGradient id="beam" x1="0" y1="1" x2="1" y2="0">
    <stop stop-color="#a86331" stop-opacity="0"/><stop offset=".5" stop-color="#ffe9ae"/>
    <stop offset="1" stop-color="#cc8742" stop-opacity=".03"/>
  </linearGradient>
  <radialGradient id="glow"><stop stop-color="#ffc579" stop-opacity=".30"/><stop offset="1" stop-color="#c58648" stop-opacity="0"/></radialGradient>
  <radialGradient id="blue"><stop stop-color="#78cbff" stop-opacity=".35"/><stop offset="1" stop-color="#4872c8" stop-opacity="0"/></radialGradient>
  <clipPath id="planet"><circle cx="510" cy="500" r="302"/></clipPath>
`;

const disc = `
  <circle cx="500" cy="500" r="486" fill="url(#glow)"/>
  <circle cx="500" cy="500" r="354" fill="url(#bronze)" stroke="#f8d294" stroke-width="2"/>
  ${Array.from({ length: 100 }, (_, index) => `<circle cx="500" cy="500" r="${141 + index * 2.08}" fill="none" stroke="${index % 4 ? "#291506" : "#ffeea4"}" stroke-opacity="${index % 4 ? ".34" : ".55"}" stroke-width="1.1"/>`).join("")}
  <path d="M500 146a354 354 0 0 1 336 243M499 854a354 354 0 0 1-336-239" fill="none" stroke="#fff0b5" stroke-opacity=".63" stroke-width="3"/>
  <circle cx="500" cy="500" r="132" fill="url(#label)" stroke="#f3bd75" stroke-opacity=".72"/>
  <circle cx="500" cy="500" r="117" fill="none" stroke="#eab573" stroke-opacity=".55"/>
  <path d="M451 500h98M500 451v98" stroke="#eab573" stroke-opacity=".58"/>
  <circle cx="500" cy="500" r="34" fill="none" stroke="#eab573" stroke-width="1.5"/>
  <circle cx="500" cy="500" r="9" fill="#05060a"/>
  <path d="M463 438h74m-74 124h74" stroke="#eab573" stroke-opacity=".7"/>
`;

const earth = `
  <circle cx="445" cy="420" r="475" fill="url(#blue)"/>
  <ellipse cx="505" cy="510" rx="452" ry="172" transform="rotate(-24 505 510)" fill="none" stroke="#7492b5" stroke-opacity=".48" stroke-dasharray="4 12"/>
  <circle cx="510" cy="500" r="302" fill="url(#ocean)" stroke="#5d96bd" stroke-opacity=".55" stroke-width="3"/>
  <g clip-path="url(#planet)" fill="#98b9ad">
    <path opacity=".58" d="M240 360l53-66 72-12 30-39 54 13 35 28-15 42 26 36-38 29-55-7-24 24-33-13-44 25-22-1-7 39-51-20-8-55zM396 425l48 3 50 40 47 13 20 45-28 37-6 46-44 42-15 66-34-23-14-63-37-58-4-65-17-39zM575 254l64 10 89 34 51 43 20 81-37-35-33 12-38-31-45 9-21-47-53 9-43-39z"/>
    <path d="M200 364q144-67 331-29t319 67M191 514q125-57 225-40t300 102M227 613q91 15 150 10t268 75M294 302q111 9 154 34t176 17" fill="none" stroke="#deeff4" stroke-opacity=".26" stroke-width="11" stroke-linecap="round"/>
    <path d="M211 523q141-64 258-43m-249-85q149-41 219-23m-171 272q120 28 166 12" fill="none" stroke="#edf9ff" stroke-opacity=".28" stroke-width="3"/>
  </g>
  <path d="M244 648A304 304 0 0 1 571 203" stroke="#a1d6f1" stroke-width="4" stroke-opacity=".65" fill="none"/>
  <path d="M75 690C17 601 273 408 515 351c190-44 345-75 412-25" fill="none" stroke="#7fa1c5" stroke-opacity=".38"/>
`;

const audio = `
  <circle cx="500" cy="500" r="470" fill="url(#glow)"/>
  <rect x="105" y="258" width="790" height="484" fill="#12111b" fill-opacity=".75" stroke="#a37f52" rx="10"/>
  <path d="M105 380h790m-790 120h790m-790 120h790M230 258v484m135-484v484m135-484v484m135-484v484m135-484v484" fill="none" stroke="#a37f52" stroke-opacity=".26" stroke-dasharray="3 7"/>
  ${Array.from({ length: 121 }, (_, index) => {
    const envelope = Math.pow(Math.sin(index / 120 * Math.PI), 1.7);
    const amplitude = 4 + Math.abs(Math.sin(index * 1.742) * Math.cos(index * .11)) * envelope * 181;
    const x = 130 + index * 6.15;
    return `<path d="M${x} ${500 - amplitude}v${2 * amplitude}" stroke="#ffda95" stroke-opacity="${.27 + envelope * .72}" stroke-width="2.6"/>`;
  }).join("")}
  <path d="M106 500h788" fill="none" stroke="#fff3cb" stroke-opacity=".64"/>
  <circle cx="137" cy="284" r="5" fill="#ffe099"/>
  <circle cx="858" cy="713" r="6" fill="#ffe099"/>
`;

const pulsars = [9, 32, 58, 87, 112, 137, 162, 191, 211, 232, 260, 287, 318, 345].map((angle, index) => {
  const length = 191 + (index * 73 % 235);
  return `<g transform="rotate(${angle} 500 500)">
    <path d="M510 500h${length - 10}" stroke="#ebc17e" stroke-opacity="${index % 3 ? ".41" : ".84"}"/>
    <path d="M${500 + length * .56} 492v16m14-16v16m22-17v18" stroke="#ffdda5" stroke-opacity=".66"/>
    <circle cx="${500 + length}" cy="500" r="${index % 3 ? 3.5 : 6}" fill="#ffdfa7"/>
  </g>`;
}).join("");

const departure = `
  <circle cx="380" cy="665" r="400" fill="url(#blue)"/>
  <path d="M20 788C192 523 404 463 649 536s301 210 345 369" fill="none" stroke="#6894c1" stroke-width="5" stroke-opacity=".38"/>
  <path d="M20 806C192 541 404 481 649 554s301 208 345 369" fill="none" stroke="#94d0df" stroke-opacity=".28"/>
  <g fill="none" stroke-width="2.4">
    <path d="M130 647C375 622 420 452 862 170" stroke="url(#beam)"/>
    <path d="M130 647C423 651 538 506 910 419" stroke="#91c5df" stroke-opacity=".72" stroke-dasharray="6 8"/>
  </g>
  <circle cx="826" cy="194" r="56" fill="url(#glow)"/>
  <circle cx="826" cy="194" r="8" fill="#fff1bf"/>
  <circle cx="871" cy="429" r="6" fill="#a6daef"/>
  <circle cx="130" cy="647" r="11" fill="#90d1e5"/>
`;

const signal = `
  <circle cx="500" cy="500" r="380" fill="url(#glow)" opacity=".68"/>
  <circle cx="500" cy="500" r="240" fill="none" stroke="#93643e" stroke-opacity=".55" stroke-dasharray="2 8"/>
  <circle cx="500" cy="500" r="153" fill="none" stroke="#b78858" stroke-opacity=".68"/>
  <circle cx="500" cy="500" r="76" fill="none" stroke="#f5bd78" stroke-opacity=".76"/>
  <path d="M500 135v266m0 194v270M135 500h266m194 0h270" fill="none" stroke="#e7a665" stroke-opacity=".38" stroke-dasharray="4 9"/>
  <path d="M500 453l5 42 42 5-42 5-5 42-5-42-42-5 42-5z" fill="#ffedbb"/>
  <circle cx="500" cy="500" r="8" fill="#fff8dc"/>
`;

export function illustration(motif: Motif) {
  const drawings: Record<Motif, string> = {
    record: disc,
    earth,
    sound: audio,
    pulsars: `<circle cx="500" cy="500" r="449" fill="url(#glow)"/>
      <circle cx="500" cy="500" r="305" fill="none" stroke="${colors.gold}" stroke-opacity=".26" stroke-dasharray="4 9"/>
      <circle cx="500" cy="500" r="398" fill="none" stroke="${colors.frost}" stroke-opacity=".22"/>
      ${pulsars}<circle cx="500" cy="500" r="12" fill="${colors.gold}"/>
      <circle cx="500" cy="500" r="31" fill="none" stroke="${colors.gold}" stroke-opacity=".58"/>`,
    departure,
    signal,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000"><defs>${defs}</defs>${drawings[motif]}</svg>`;
}
