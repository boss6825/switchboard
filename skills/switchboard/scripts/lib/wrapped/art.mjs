// Spot illustrations for the answer next to each question. Each one uses the
// same four inks, a 400-unit artboard and a halftone plate for the shadows.
const spark = (x, y, r, color = "var(--fg)") =>
  `<path transform="translate(${x} ${y}) scale(${r / 20})" stroke="none" fill="${color}" d="M0-23Q2-3 20 0Q2 3 0 23Q-2 3-20 0Q-2-3 0-23Z"/>`;

function eyes(x, y, gap = 45, size = 1) {
  return `<g fill="var(--ink)" stroke="none" transform="translate(${x} ${y}) scale(${size})">
    ${[0, gap].map((dx) => `<path transform="translate(${dx})" d="M11-10 L0-3 11 1 C10 34-12 34-12 0 C-12-30 6-34 11-10Z"/>`).join("")}
  </g>`;
}

const smile = `<path d="M-33 0Q0 43 33 0M-39 3l9-8M39 3l-9-8" fill="none" stroke-width="5"/>`;
const wings = `<path fill="var(--paper)" d="M-36 6Q-98 33-162-33Q-174 4-143 28Q-150 60-116 73Q-111 102-63 98Z"/>
  <path fill="none" stroke-width="5" d="M-143 28Q-119 50-80 44M-116 73Q-94 80-72 74"/>`;

function terminal(dots) {
  return `${spark(37, 50, 23)}${spark(375, 282, 23)}${spark(32, 300, 12)}
  <path fill="none" stroke="var(--fg)" stroke-width="10" d="M367 64C301 13 280 41 328 99S427 188 310 222"/>
  <g transform="rotate(-10 200 200)">
    <path fill="var(--ink)" d="M87 300v29q0 11 14 11h197q11 0 11-11v-29Z"/>
    <rect x="83" y="74" width="255" height="249" rx="32"/>
    <rect x="83" y="74" width="255" height="249" rx="32" fill="${dots}"/>
    <rect x="50" y="74" width="241" height="249" rx="32"/>
    <path fill="var(--paper)" d="M87 110Q169 98 252 110Q276 116 258 240Q254 260 90 249Q72 246 76 138Q77 116 87 110Z"/>
    ${eyes(137, 161, 52, 1.13)}
    <g transform="translate(166 203)">${smile}</g>
    <path stroke-width="9" d="M86 285h71m74-1h24"/>
    <circle cx="204" cy="284" r="7" fill="var(--paper)" stroke-width="4"/>
    <path stroke-width="5" d="M305 185v53m12-54v54M103 57l-9-24m44 25 6-20" />
  </g>
  <g transform="translate(369 63) rotate(116)">
    <rect width="38" height="34" rx="9" x="-19" y="-17" fill="var(--paper)"/>
    <path d="M-9-18v-17M9-18v-17"/>
  </g>`;
}

function moon(dots) {
  return `${spark(35, 97, 23)}${spark(304, 87, 41, "var(--accent)")}${spark(360, 161, 17)}${spark(310, 354, 13)}${spark(51, 330, 16)}
  <g transform="rotate(-14 200 200)">
    <path d="M236 39A163 163 0 1 0 346 272C201 283 164 119 236 39Z"/>
    <path fill="${dots}" stroke="none" d="M49 142C9 318 235 452 346 272C296 345 89 338 49 142Z"/>
    <path fill="none" stroke="var(--paper)" stroke-width="8" d="M79 132Q102 82 159 71M71 155l-2 8"/>
    <path fill="var(--ink)" d="M81 176L82 159H251V182Q246 225 222 215L198 180H181Q171 229 128 214Q112 210 102 175Z"/>
    <path stroke="var(--paper)" stroke-width="6" d="M119 190l15-19m-2 28 22-28m63 13 11-13"/>
    <g transform="translate(181 243) rotate(-7)">${smile}</g>
  </g>`;
}

function stopwatch(dots) {
  return `${spark(319, 102, 28)}${spark(87, 332, 22)}
  <g transform="translate(197 195) rotate(16)">
    ${wings}<g transform="scale(-1 1)">${wings}</g>
    <rect x="-15" y="-129" width="30" height="46"/>
    <rect x="-36" y="-151" width="72" height="30" rx="7"/>
    <path stroke-width="4" d="M-19-145v18m13-18v18m13-18v18m13-18v18"/>
    <path d="M-94-57l-27-26 26-24 26 30M69-76l23-27 26 26-27 26"/>
    <circle cy="23" r="124"/><circle cy="23" r="124" fill="${dots}"/>
    <circle cy="17" r="102" fill="var(--paper)"/>
    ${Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${30 * i} 0 17)" stroke-width="${i % 3 ? 4 : 7}" d="M0-72v10"/>`).join("")}
    <path d="M-42-17L0 17 40-35" stroke-width="11" fill="none"/>
    <circle cy="17" r="13"/>
    <g transform="translate(0 48) scale(.75)">${smile}</g>
    <path stroke-width="6" d="M-180-44h51m-67-24h44m-57 50h21"/>
  </g>`;
}

function repeat(dots) {
  const arrow = "M62 223C24 94 158-9 278 58L301 22 354 148 217 138 232 116C167 85 101 154 125 223Z";
  return `${spark(52, 68, 21)}${spark(358, 342, 24)}
  <g transform="rotate(-12 200 200)">
    <path d="${arrow}" transform="translate(0 10)" fill="var(--ink)"/>
    <path d="${arrow}"/>
    <path d="M62 223Q42 136 103 84Q58 163 125 223Z" fill="${dots}" stroke="none"/>
    <g transform="rotate(180 200 200)">
      <path d="${arrow}" transform="translate(0 -10)" fill="var(--ink)"/>
      <path d="${arrow}" fill="var(--paper)"/>
      <path d="M62 223Q42 136 103 84Q58 163 125 223Z" fill="${dots}" stroke="none"/>
    </g>
    ${eyes(178, 189, 45, 1)}
    <g transform="translate(201 221) scale(.66)">${smile}</g>
  </g>`;
}

function meltdown(dots) {
  return `${spark(90, 53, 25)}${spark(356, 138, 17)}${spark(39, 288, 20)}
  <path d="M133 311C-13 266 98 140 45 103Q119 108 122 158C178 103 120 70 202 11Q194 70 241 90Q261 78 267 46Q323 89 296 180Q348 162 339 109C402 225 325 308 281 316Z"/>
  <path stroke="none" fill="var(--paper)" d="M114 246Q105 225 116 180Q154 216 169 168L201 93Q209 122 246 158L271 223Z"/>
  <g transform="translate(201 263) rotate(10)">
    <path fill="var(--ink)" d="M-93-72h185l39 129q7 29-26 32h-210q-33 0-26-32Z"/>
    <path d="M-100-66H98L129 48q9 28-22 28h-214q-31 0-22-28Z"/>
    <path d="M-100-66H98L129 48q9 28-22 28h-214q-31 0-22-28Z" fill="${dots}"/>
    <rect x="-103" y="-90" width="206" height="138" rx="24" fill="var(--paper)"/>
    <path d="M-70-58l46 24-46 17M70-58l-46 24 46 17M-36 21Q0-21 36 21" fill="none" stroke-width="10"/>
  </g>`;
}

function robot(dots) {
  return `${spark(51, 105, 23)}${spark(350, 301, 22)}
  <g transform="rotate(9 200 200)">
    <path d="M198 170V113"/>
    <circle cx="198" cy="113" r="17"/>
    <ellipse cx="198" cy="65" rx="109" ry="27" fill="none" stroke-width="23"/>
    <ellipse cx="198" cy="65" rx="109" ry="27" stroke="var(--accent)" fill="none" stroke-width="11"/>
    <rect x="34" y="208" width="328" height="72" rx="21"/>
    <rect x="65" y="155" width="266" height="181" rx="54"/>
    <rect x="65" y="155" width="266" height="181" rx="54" fill="${dots}"/>
    <rect x="65" y="147" width="266" height="172" rx="54" fill="var(--paper)"/>
    <rect x="92" y="173" width="212" height="93" rx="42" fill="var(--ink)"/>
    <path d="M128 228q18-44 36 0m68 0q18-44 36 0" fill="none" stroke="var(--accent)" stroke-width="12"/>
    <path d="M169 292h58m-43-9v18m28-18v18" stroke-width="5"/>
  </g>`;
}

function star(dots) {
  const shape =
    "M195 37Q201 21 209 38L257 137 366 149Q381 151 364 166L286 243 306 348Q309 364 294 356L198 302 97 349Q82 356 86 338L111 233 35 153Q23 138 39 137L148 133Z";
  return `${spark(84, 85, 25)}${spark(354, 245, 20)}
  <g transform="rotate(-10 200 200)">
    <path d="${shape}" transform="translate(5 12)" fill="var(--ink)"/>
    <path d="${shape}"/>
    <path fill="${dots}" d="M88 345L200 270 304 354 198 302Z" stroke="none"/>
    <path d="M94 165Q196 139 308 165L282 217Q239 246 201 208Q153 245 116 215Z" fill="var(--ink)"/>
    <path d="M134 175L182 192Q141 220 134 175M266 175L218 192Q259 220 266 175" stroke="none" fill="var(--paper)"/>
    <path d="M179 247q32 8 48-13" stroke-width="6" fill="none"/>
  </g>`;
}

function trophy(dots) {
  return `${spark(44, 195, 23)}${spark(348, 241, 25)}${spark(286, 40, 15)}
  <g transform="rotate(9 200 200)">
    <path d="M126 111H48Q53 209 153 211M275 111H352Q347 209 247 211" stroke-width="36" fill="none"/>
    <path d="M126 111H48Q53 209 153 211M275 111H352Q347 209 247 211" stroke-width="21" stroke="var(--accent)" fill="none"/>
    <path d="M182 225Q182 298 133 302L133 326H267V302Q218 298 218 225Z"/>
    <path d="M95 78H305Q306 248 200 251Q94 248 95 78Z"/>
    <path d="M301 86Q280 222 160 237Q293 287 301 86Z" fill="${dots}" stroke="none"/>
    <rect x="85" y="60" width="230" height="32" rx="13"/>
    <rect x="105" y="312" width="190" height="45" rx="9" fill="var(--ink)"/>
    <rect x="151" y="321" width="98" height="24" rx="4" fill="var(--paper)" stroke="none"/>
    <path stroke="var(--paper)" stroke-width="10" d="M118 117l6 38"/>
    ${eyes(177, 150)}<g transform="translate(200 189)">${smile}</g>
  </g>`;
}

function heart(dots) {
  const shape = "M198 313C-105 142 117-34 198 104C285-34 487 134 198 313Z";
  return `${spark(31, 221, 23)}${spark(331, 25, 17)}${spark(358, 191, 27)}
  <g transform="rotate(-12 200 200)">
    <path d="${shape}" fill="var(--ink)" transform="translate(0 13)"/>
    <path d="${shape}"/>
    <path d="M62 142Q108 249 309 199Q255 277 198 313Q64 236 62 142Z" fill="${dots}" stroke="none"/>
    <path stroke="var(--paper)" stroke-width="11" d="M92 127q6-33 42-35" fill="none"/>
    ${eyes(171, 159, 48, 1.15)}
    <g transform="translate(198 201)">${smile}</g>
  </g>
  <path d="M229 223L246 364 279 330 309 377 341 357 310 311 358 299Z" fill="var(--paper)"/>`;
}

function watch(dots) {
  return `${spark(40, 304, 21)}${spark(364, 87, 21)}
  <g transform="rotate(-13 200 200)">
    <path fill="var(--fg)" stroke="none" d="M24 200C119 28 281 28 376 200C281 372 119 372 24 200Z"/>
    <path d="M24 200C119 56 281 56 376 200C281 344 119 344 24 200Z" fill="var(--paper)"/>
    <path d="M31 199Q164 14 370 199Q206 104 31 199Z" stroke="none" fill="${dots}"/>
    <circle cx="202" cy="200" r="92"/>
    <circle cx="202" cy="200" r="51" fill="var(--ink)"/>
    ${spark(228, 171, 26, "var(--paper)")}
    <circle cx="184" cy="214" r="9" fill="var(--paper)" stroke="none"/>
    <path d="M200 29v39m-76-21 13 33m139-33-13 33M200 371v-39m-76 21 13-33m139 33-13-33" stroke="var(--accent)" stroke-width="11"/>
  </g>`;
}

function keyboard(dots) {
  return `${spark(365, 201, 22)}${spark(66, 247, 24)}
  <g transform="rotate(14 144 134)">
    <rect x="53" y="58" width="192" height="160" rx="28"/>
    <rect x="53" y="58" width="192" height="160" rx="28" fill="${dots}"/>
    <rect x="53" y="38" width="192" height="150" rx="28"/>
    <path d="M116 82l65 65m0-65-65 65" stroke-width="19"/>
  </g>
  <g transform="rotate(-14 238 247)">
    <rect x="138" y="177" width="200" height="176" rx="28" fill="var(--ink)"/>
    <rect x="138" y="161" width="200" height="167" rx="28" fill="var(--paper)"/>
    ${eyes(211, 232, 45, 1.18)}
    <path d="M205 273q14-14 30 0t30 0" fill="none"/>
  </g>
  <path stroke="var(--fg)" d="M273 103l17-41m3 51 39-20m-209 201-25 15m39 9-8 28" stroke-width="9"/>
  `;
}

function orbit(dots) {
  return `${spark(69, 91, 22)}${spark(292, 63, 36, "var(--accent)")}${spark(315, 320, 31)}${spark(148, 345, 14)}
  <g transform="rotate(-30 200 200)">
    <ellipse cx="200" cy="200" rx="195" ry="47" stroke="var(--fg)" fill="none" stroke-width="9"/>
    <circle cx="200" cy="200" r="116"/>
    <path d="M317 200A116 116 0 0 1 84 200Q263 358 317 200Z" stroke="none" fill="${dots}"/>
    <path d="M5 200a195 47 0 0 0 390 0" stroke-width="18" fill="none"/>
    <path d="M5 200a195 47 0 0 0 390 0" stroke="var(--paper)" stroke-width="8" fill="none"/>
    <path d="M152 185q16 23 32 0m24 0q16 23 32 0" fill="none"/>
    <path d="M138 135q34-32 69-25" stroke="var(--paper)" stroke-width="11" fill="none"/>
  </g>`;
}

const drawings = {
  "top-agents": terminal,
  hours: moon,
  "longest-run": stopwatch,
  catchphrase: repeat,
  rage: meltdown,
  "ai-verdict": robot,
  "alter-ego": star,
  "best-project": trophy,
  soulmate: heart,
  honeytrap: watch,
  typos: keyboard,
  summary: orbit,
};

export function illustration(cardId, index) {
  const draw = drawings[cardId] ?? star;
  const id = `dots-${index}`;
  return `<svg class="art" viewBox="0 0 400 400" aria-hidden="true">
    <defs><pattern id="${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
      <circle cx="4.5" cy="4.5" r="1.9" fill="var(--ink)"/>
    </pattern></defs>
    <g stroke="var(--ink)" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="var(--accent)">
      ${draw(`url(#${id})`)}
    </g>
  </svg>`;
}
