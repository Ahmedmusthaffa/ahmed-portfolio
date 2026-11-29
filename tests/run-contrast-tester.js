const fs = require('fs');
const path = require('path');
const ColorContrastChecker = require('./color-contrast-checker');

const ccc = new ColorContrastChecker();

console.log('================================================================');
console.log('🎨 COLOR CONTRAST TESTER (WCAG 2.1 & bbc/color-contrast-checker)');
console.log('================================================================');

// 1. Core Palette Tokens against backgrounds
const backgrounds = {
  'Deep Canvas Black': '#000000',
  'Canvas Base Dark': '#12080B',
  'Black Cherry (#2A1016)': '#2A1016',
  'Mulberry Wine (#51202C)': '#51202C',
  'Card Glass Surface (Blended)': '#1C0D12'
};

const textTokens = [
  { name: 'Headings & Pure White', hex: '#FFFFFF', size: 32, bold: true },
  { name: 'Primary Body Text', hex: '#FFFFFF', size: 16, bold: false },
  { name: 'Muted Body (75% White on Dark)', hex: '#C0BAB8', size: 15, bold: false },
  { name: 'Muted Secondary (65% White on Dark)', hex: '#ACA5A7', size: 14, bold: false },
  { name: 'Rose Plum Accent (#E890A0)', hex: '#E890A0', size: 15, bold: true },
  { name: 'Mossed Green Contrast (#7EA082)', hex: '#7EA082', size: 15, bold: true },
  { name: 'Dusky Leaf Contrast (#8EA390)', hex: '#8EA390', size: 14, bold: false },
  { name: 'Champagne Rose (#DEA295)', hex: '#DEA295', size: 16, bold: true },
  { name: 'Submit Button Text (#12080B on White)', hex: '#12080B', bg: '#FFFFFF', size: 16, bold: true },
  { name: 'Sound FX Toggle Text', hex: '#F8F4F5', bg: '#1A0B10', size: 13, bold: true },
  { name: 'Filter Pill Active Text (#12080B on Rose)', hex: '#12080B', bg: '#E890A0', size: 14, bold: true },
  { name: 'Form Input Placeholder (#B8B0B2)', hex: '#B8B0B2', bg: '#16080C', size: 14, bold: false }
];

let totalTests = 0;
let passedAA = 0;
let passedAAA = 0;
const failures = [];

console.log('\n--- 1. PALETTE & TOKEN CONTRAST MATRIX ---');

for (const token of textTokens) {
  const bgHex = token.bg || backgrounds['Canvas Base Dark'];
  const bgName = token.bg ? 'Custom Element Surface' : 'Canvas Base Dark (#12080B)';
  const result = ccc.check(token.hex, bgHex, token.size, token.bold);
  totalTests++;

  const status = result.WCAG_AA ? '✅ PASS' : '❌ FAIL';
  const aaaStatus = result.WCAG_AAA ? '🌟 AAA' : 'AA only';
  if (result.WCAG_AA) passedAA++;
  if (result.WCAG_AAA) passedAAA++;
  else if (!result.WCAG_AA) {
    failures.push({ token: token.name, hex: token.hex, bg: bgHex, ratio: result.ratio, min: result.minRequiredAA });
  }

  console.log(`[${status}] ${token.name}`);
  console.log(`       Foreground: ${token.hex} | Background: ${bgHex} (${bgName})`);
  console.log(`       Ratio: ${result.ratio}:1 (Required: ${result.minRequiredAA}:1) [${aaaStatus}]\n`);
}

// 2. Test against Deep Canvas Black (#000000)
console.log('--- 2. CONTRAST AGAINST PURE BLACK (#000000) ---');

const blackBackgroundPairs = [
  { name: 'Rose Plum Accent (#E890A0)', hex: '#E890A0', size: 15, bold: true },
  { name: 'Mossed Green Contrast (#7EA082)', hex: '#7EA082', size: 15, bold: true },
  { name: 'Champagne Rose (#DEA295)', hex: '#DEA295', size: 16, bold: true },
  { name: 'Primary White Text', hex: '#FFFFFF', size: 16, bold: false }
];

for (const pair of blackBackgroundPairs) {
  const result = ccc.check(pair.hex, '#000000', pair.size, pair.bold);
  totalTests++;
  const status = result.WCAG_AA ? '✅ PASS' : '❌ FAIL';
  if (result.WCAG_AA) passedAA++;
  if (result.WCAG_AAA) passedAAA++;
  else if (!result.WCAG_AA) {
    failures.push({ token: pair.name, hex: pair.hex, bg: '#000000', ratio: result.ratio, min: result.minRequiredAA });
  }
  console.log(`[${status}] ${pair.name} on #000000: ${result.ratio}:1`);
}

console.log('\n================================================================');
console.log(`AUDIT RESULTS: ${passedAA}/${totalTests} Passed WCAG AA (${Math.round((passedAA/totalTests)*100)}%)`);
console.log(`               ${passedAAA}/${totalTests} Passed WCAG AAA (${Math.round((passedAAA/totalTests)*100)}%)`);
console.log('================================================================');

if (failures.length > 0) {
  console.log('FAILURES TO RESOLVE:');
  console.log(JSON.stringify(failures, null, 2));
  process.exit(1);
} else {
  console.log('🎉 ALL CONTRAST RATIOS MEET OR EXCEED WCAG 2.1 AA ACCESSIBILITY STANDARDS!');
  process.exit(0);
}
