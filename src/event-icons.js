// Original 64-unit pictograms. Only static paths from this module enter the SVG.
const art = {
  break: `
    <path d="M22 17q-6-4 0-10m11 10q-6-4 0-10m11 10q-6-4 0-10" fill="none" stroke="#ffe0a6"/>
    <path d="M45 25h5a9 9 0 0 1 0 18h-8v-6h8a3 3 0 0 0 0-6h-5" fill="#ffc05e"/>
    <path d="M10 23h37v13a18 18 0 0 1-36 0Z" fill="url(#violet)"/>
    <ellipse cx="28.5" cy="24" rx="18.5" ry="4" fill="#633143" stroke="#ffd398"/>
    <path d="M29 46l-7-7c-4-5 3-10 7-5 4-5 11 0 7 5Z" fill="#ffb24c"/>
    <path d="M6 52h52l-7 6H13Z" fill="url(#gold)"/>`,
  deal: `
    <path d="M10 43q4-28 15-35l9 5 7-3q10 8 13 33Z" fill="url(#violet)"/>
    <path d="M15 32q17-14 34 0l-5 17-12 8-12-8Z" fill="#24172f"/>
    <path d="m22 34 6 3m14-3-6 3" stroke="#ffc356"/>
    <path d="M5 30q27-9 54 0" fill="none" stroke="#ffbd58" stroke-width="5"/>
    <path d="m11 38 22 17-23 3Zm42 0L31 55l23 3Z" fill="url(#violet)"/>
    <path d="m32 42 6 7-6 9-6-9Z" fill="url(#gold)"/>`,
  slot: `
    <path d="M49 42h7V21" fill="none" stroke="#ffc566" stroke-width="5"/>
    <circle cx="56" cy="16" r="5" fill="#ff5991"/>
    <rect x="5" y="12" width="46" height="45" rx="7" fill="url(#violet)"/>
    <rect x="8" y="21" width="40" height="21" rx="3" fill="#fff1d2"/>
    <path d="M21 21v21m14-21v21" stroke="#d8a280"/>
    <path d="M11 28h7l-5 9m12-9h7l-5 9m11-9h7l-5 9" fill="none" stroke="#d93663" stroke-width="3"/>
    <rect x="17" y="47" width="22" height="5" rx="2" fill="#ffc14a"/>
    <path d="M16 12q12-17 24 0Z" fill="url(#gold)"/>`,
  studio: `
    <path d="M10 6h29l11 12v40H10Z" fill="#ffe2aa"/>
    <path d="M39 6v13h11M17 18h13M17 26h25M17 33h14" fill="none" stroke="#93522a"/>
    <path d="M17 49q8-17 7-6t7 2" fill="none" stroke="#8445c5"/>
    <path d="m32 47 3-12 18-21 7 6-18 22Z" fill="url(#violet)"/>
    <path d="m32 47 3-12 7 7Z" fill="url(#gold)"/>`,
  screening: `
    <path d="M31 22C4 25 12 0 24 8q6 4 7 14Zm2 0C60 25 52 0 40 8q-6 4-7 14Z" fill="url(#gold)"/>
    <rect x="10" y="27" width="44" height="30" rx="4" fill="url(#violet)"/>
    <rect x="6" y="19" width="52" height="13" rx="3" fill="#e1aeff"/>
    <path d="M26 19h12v38H26Z" fill="url(#gold)"/>
    <path d="m27 34 13 8-13 8Z" fill="#fff5dd"/>`,
  horror: `
    <path d="M9 55V29a23 23 0 1 1 46 0v26l-11-7-12 10-12-10Z" fill="url(#violet)"/>
    <path d="M13 44V28a19 19 0 0 1 38 0v16l-8-4-11 9-11-9Z" fill="#f3deff" stroke="none"/>
    <ellipse cx="23" cy="26" rx="4" ry="7"/><ellipse cx="41" cy="26" rx="4" ry="7"/>
    <ellipse cx="32" cy="38" rx="4" ry="6" fill="#ff825d"/>`,
  recut: `
    <path d="m4 10 54 15-4 15L1 25Z" fill="url(#violet)"/>
    <path d="m9 17 42 12" stroke="#ffe3ff" stroke-width="6" stroke-dasharray="6 4"/>
    <path d="M24 42 51 6q6 12-18 33L17 53ZM40 43 13 6Q7 18 31 39l16 14Z" fill="#ffe8be"/>
    <circle cx="32" cy="33" r="3" fill="#bf69f8"/>
    <g fill="#321b39" stroke="#ffac46" stroke-width="5"><circle cx="17" cy="49" r="8"/><circle cx="47" cy="49" r="8"/></g>`,
  pace: `
    <path d="M28 6h15v7H28Z" fill="url(#gold)"/>
    <circle cx="35" cy="35" r="23" fill="url(#violet)"/>
    <circle cx="35" cy="35" r="17" fill="#382044"/>
    <path d="M35 21v4m13 10h-4M35 49v-4" stroke="#fff1ce"/>
    <path d="M34 34 44 24" stroke="#ff8f61" stroke-width="4"/>
    <circle cx="35" cy="35" r="3" fill="#fff1ce"/>
    <path d="M5 25h14M2 35h23M7 45h11" stroke="#ffbe56" stroke-width="4"/>`,
  awards: `
    <path d="M19 14H5q0 20 18 20m22-20h14q0 20-18 20" fill="none" stroke="#ffb44c" stroke-width="5"/>
    <path d="M15 8h34q0 28-13 31v9l8 3H20l8-3v-9Q15 36 15 8Z" fill="url(#gold)"/>
    <path d="m32 14 3 6 7 1-5 5 1 6-6-3-6 3 1-6-5-5 7-1Z" fill="#fff3cd" stroke="#b86929"/>
    <rect x="16" y="50" width="32" height="9" rx="2" fill="url(#violet)"/>`,
  film: `
    <path d="M26 52h34v-9H35Z" fill="#ffb355"/>
    <circle cx="29" cy="30" r="24" fill="url(#violet)"/>
    <g fill="#351d42"><circle cx="29" cy="14" r="4"/><circle cx="29" cy="46" r="4"/>
    <circle cx="13" cy="30" r="4"/><circle cx="45" cy="30" r="4"/></g>
    <path d="M17 30q12-16 24 0-12 16-24 0Z" fill="#fff3db"/>
    <circle cx="29" cy="30" r="5" fill="#ff507a"/>
    <path d="m51 5 2 7 7 2-7 2-2 7-2-7-7-2 7-2Z" fill="#ffc556"/>`,
  rehearsal: `
    <path d="M32 6Q22 14 9 14q0 34 23 44 23-10 23-44Q42 14 32 6Z" fill="url(#gold)"/>
    <path d="M32 14q-9 6-16 6 1 21 16 31 15-10 16-31-7 0-16-6Z" fill="url(#violet)"/>
    <path d="m35 18-13 17h8l-1 10 13-18h-8Z" fill="#ffdf87"/>`
};

export function eventIcon(id) {
  return `<svg viewBox="0 0 64 64" fill="#301732" stroke="#301732" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
    <defs>
      <linearGradient id="gold" x2="0" y2="1"><stop stop-color="#ffe486"/><stop offset="1" stop-color="#ff823e"/></linearGradient>
      <linearGradient id="violet" x2="0" y2="1"><stop stop-color="#dfaeff"/><stop offset="1" stop-color="#9347e9"/></linearGradient>
    </defs>${art[id]}</svg>`;
}
