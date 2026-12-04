/**
 * Builds a clean, scannable 16:9 PowerPoint-format PDF presentation for Georgian HR managers.
 * Uses JOBX's official FiraGO typeface, brand logo, crisp SVG icons, and verified platform metrics.
 *
 * Usage:
 *   npx tsx scripts/build-hr-presentation.ts --desktop
 */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import {
  invoiceContact,
  premiumDays,
  premiumPriceGEL,
  vipDays,
  vipPriceGEL,
} from '../lib/billing';

function findChrome(): string {
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error('Google Chrome / Chromium binary not found');
}

async function dataUri(filePath: string, mime: string): Promise<string> {
  const buf = await readFile(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const ICONS = {
  linkedin: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>`,
  facebook: `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02z"/></svg>`,
  instagram: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>`,
  globe: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  check: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  users: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  search: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  filter: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`,
  message: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  building: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/></svg>`,
  chart: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  megaphone: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>`,
  phone: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
  mail: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>`,
};

async function buildHtml(): Promise<string> {
  const root = process.cwd();
  const [fontRegular, fontSemiBold, fontBold, logoPng] = await Promise.all([
    dataUri(resolve(root, 'public/fonts/FiraGO-Regular.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/fonts/FiraGO-SemiBold.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/fonts/FiraGO-Bold.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/brand/jobx.png'), 'image/png'),
  ]);

  const socialPills = (dark = false) => `
    <div class="social-row${dark ? ' social-row--dark' : ''}">
      <span class="social-chip">${ICONS.globe}<span>JOBX.ge</span></span>
      <span class="social-chip">${ICONS.linkedin}<span>LinkedIn</span></span>
      <span class="social-chip">${ICONS.facebook}<span>Facebook</span></span>
      <span class="social-chip">${ICONS.instagram}<span>Instagram</span></span>
    </div>
  `;

  const slideFooter = (num: number) => `
    <footer class="slide-footer">
      <div class="slide-footer-brand">
        <img src="${logoPng}" alt="JOBX" class="footer-logo" />
        <span class="footer-dot"></span>
        <span>შეთავაზება HR დეპარტამენტისთვის</span>
      </div>
      <span class="slide-num">0${num} <span>/ 07</span></span>
    </footer>
  `;

  return `<!doctype html>
<html lang="ka">
<head>
  <meta charset="utf-8" />
  <title>JOBX — პრეზენტაცია HR დეპარტამენტისთვის</title>
  <style>
    @font-face {
      font-family: 'FiraGO';
      src: url('${fontRegular}') format('woff2');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'FiraGO';
      src: url('${fontSemiBold}') format('woff2');
      font-weight: 600;
      font-style: normal;
    }
    @font-face {
      font-family: 'FiraGO';
      src: url('${fontBold}') format('woff2');
      font-weight: 700;
      font-style: normal;
    }

    @page {
      size: 13.333in 7.5in;
      margin: 0;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    html, body {
      margin: 0;
      padding: 0;
      font-family: 'FiraGO', -apple-system, BlinkMacSystemFont, sans-serif;
      color: #141e33;
      background: #ffffff;
      font-feature-settings: "kern" 1, "tnum" 1;
      text-rendering: geometricPrecision;
    }

    .slide {
      position: relative;
      width: 1280px;
      height: 720px;
      padding: 48px 68px 76px;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
      display: flex;
      flex-direction: column;
      background: #ffffff;
    }
    .slide:last-child {
      page-break-after: auto;
      break-after: auto;
    }

    /* ── Social distribution pills ── */
    .social-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .social-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      border-radius: 999px;
      background: #edf2ff;
      border: 1px solid #d5e2ff;
      color: #1032a5;
      font-size: 12.5px;
      font-weight: 600;
      letter-spacing: 0.01em;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .social-row--dark .social-chip {
      background: rgba(255, 255, 255, 0.14);
      border-color: rgba(255, 255, 255, 0.24);
      color: #ffffff;
    }

    /* ── Cover & Closing slides ── */
    .slide--hero {
      background: linear-gradient(130deg, #0b1c4d 0%, #163fb2 56%, #0f74d4 100%);
      color: #ffffff;
      padding: 56px 72px 60px;
      justify-content: space-between;
    }
    .hero-glow {
      position: absolute;
      inset: 0;
      background-image:
        radial-gradient(circle at 86% 16%, rgba(255, 255, 255, 0.14) 0, transparent 40%),
        radial-gradient(circle at 10% 90%, rgba(14, 141, 233, 0.34) 0, transparent 44%);
      pointer-events: none;
    }
    .hero-top {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .logo-pill {
      display: inline-flex;
      align-items: center;
      padding: 10px 20px;
      border-radius: 13px;
      background: #ffffff;
      box-shadow: 0 10px 28px rgba(8, 22, 66, 0.24);
    }
    .logo-pill img {
      height: 28px;
      width: auto;
      display: block;
    }
    .hero-meta {
      padding: 7px 15px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.24);
      background: rgba(255, 255, 255, 0.08);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .hero-body {
      position: relative;
      display: grid;
      gap: 20px;
      margin: auto 0;
    }
    .hero-title {
      margin: 0;
      font-size: 54px;
      line-height: 1.12;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .hero-lead {
      margin: 0;
      max-width: 820px;
      font-size: 21px;
      line-height: 1.44;
      color: rgba(255, 255, 255, 0.9);
      font-weight: 400;
    }
    .hero-metrics {
      position: relative;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
    }
    .hero-metric {
      padding: 18px 22px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.11);
      border: 1px solid rgba(255, 255, 255, 0.2);
    }
    .hero-metric strong {
      display: block;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.01em;
      margin-bottom: 4px;
    }
    .hero-metric span {
      display: block;
      font-size: 13.5px;
      color: rgba(255, 255, 255, 0.84);
    }

    /* ── Content slide chrome ── */
    .top-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 5px;
      background: linear-gradient(90deg, #1032a5 0%, #2457e6 55%, #0e8de9 100%);
    }
    .slide-header {
      margin-bottom: 26px;
    }
    .eyebrow {
      display: inline-block;
      margin-bottom: 10px;
      padding: 4px 11px;
      border-radius: 999px;
      background: #edf2ff;
      color: #1d4ed8;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.03em;
    }
    .slide-title {
      margin: 0;
      font-size: 34px;
      line-height: 1.18;
      font-weight: 700;
      letter-spacing: -0.015em;
      color: #141e33;
    }
    .slide-subtitle {
      margin: 7px 0 0;
      font-size: 16px;
      line-height: 1.4;
      color: #5b6880;
    }

    .slide-footer {
      position: absolute;
      bottom: 24px;
      left: 68px;
      right: 68px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 12px;
      border-top: 1px solid #e7ecf4;
      font-size: 12.5px;
      color: #707e96;
    }
    .slide-footer-brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .footer-logo {
      height: 16px;
      width: auto;
      display: block;
    }
    .footer-dot {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: #c2cce0;
    }
    .slide-num {
      font-weight: 700;
      color: #141e33;
      letter-spacing: 0.02em;
    }
    .slide-num span {
      font-weight: 400;
      color: #8c98ad;
    }

    /* ── Slide 2: KPIs ── */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 18px;
    }
    .kpi-card {
      padding: 28px 24px;
      border-radius: 18px;
      background: #f7f9fd;
      border: 1px solid #e3e9f4;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .kpi-card--accent {
      background: linear-gradient(150deg, #1032a5 0%, #2457e6 100%);
      border-color: #1d4ed8;
      color: #ffffff;
    }
    .kpi-value {
      font-size: 42px;
      line-height: 1.04;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #1d4ed8;
    }
    .kpi-card--accent .kpi-value {
      color: #ffffff;
    }
    .kpi-label {
      font-size: 15.5px;
      font-weight: 700;
      color: #141e33;
      margin-top: 2px;
    }
    .kpi-card--accent .kpi-label {
      color: #ffffff;
    }
    .kpi-desc {
      font-size: 13px;
      line-height: 1.42;
      color: #5b6880;
    }
    .kpi-card--accent .kpi-desc {
      color: rgba(255, 255, 255, 0.84);
    }

    .pill-strip {
      margin-top: 24px;
      padding: 22px 26px;
      border-radius: 16px;
      background: #edf2ff;
      border: 1px solid #d5e2ff;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
    }
    .pill-item strong {
      display: block;
      font-size: 15px;
      font-weight: 700;
      color: #1032a5;
      margin-bottom: 4px;
    }
    .pill-item span {
      display: block;
      font-size: 13.5px;
      line-height: 1.42;
      color: #344460;
    }

    /* ── Slide 3: Super VIP 100% Ad Spend + Social + Chart ── */
    .split-2 {
      display: grid;
      grid-template-columns: 1.05fr 0.95fr;
      gap: 24px;
      align-items: stretch;
    }
    .ad-card {
      padding: 26px 28px;
      border-radius: 18px;
      background: linear-gradient(148deg, #0d2563 0%, #1e4ed8 100%);
      color: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 16px;
    }
    .ad-top-tag {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      width: fit-content;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      font-size: 12.5px;
      font-weight: 700;
    }
    .ad-card h3 {
      margin: 12px 0 0;
      font-size: 26px;
      line-height: 1.2;
      font-weight: 700;
      letter-spacing: -0.015em;
    }
    .ad-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 11px;
    }
    .ad-list li {
      display: grid;
      grid-template-columns: 24px 1fr;
      gap: 10px;
      align-items: center;
      font-size: 14.5px;
      line-height: 1.38;
      color: rgba(255, 255, 255, 0.94);
    }
    .ad-dot {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.18);
      display: grid;
      place-items: center;
    }

    .chart-card {
      padding: 26px 28px;
      border-radius: 18px;
      background: #f7f9fd;
      border: 1px solid #e3e9f4;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .chart-card h3 {
      margin: 0 0 3px;
      font-size: 19px;
      font-weight: 700;
      color: #141e33;
    }
    .chart-sub {
      margin: 0 0 18px;
      font-size: 13px;
      color: #647189;
    }
    .bars {
      display: grid;
      gap: 16px;
    }
    .bar-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      margin-bottom: 6px;
      font-size: 13.5px;
    }
    .bar-head strong {
      color: #141e33;
      font-weight: 600;
    }
    .bar-head span {
      color: #1d4ed8;
      font-weight: 700;
      white-space: nowrap;
    }
    .bar-track {
      height: 12px;
      border-radius: 999px;
      background: #e4eaf5;
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 999px;
      background: #94a3b8;
    }
    .bar-fill--vip {
      background: #3b82f6;
    }
    .bar-fill--svip {
      background: linear-gradient(90deg, #1032a5 0%, #2457e6 100%);
    }
    .bar-fill--top {
      background: linear-gradient(90deg, #0d9488 0%, #059669 100%);
    }
    .chart-foot {
      margin: 16px 0 0;
      padding-top: 11px;
      border-top: 1px solid #e1e7f2;
      font-size: 12px;
      color: #69768d;
    }

    /* ── Slide 4: HR Tools ── */
    .feat-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
    }
    .feat-card {
      padding: 24px 24px;
      border-radius: 16px;
      background: #f7f9fd;
      border: 1px solid #e3e9f4;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .feat-icon {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: #edf2ff;
      color: #1d4ed8;
      display: grid;
      place-items: center;
    }
    .feat-card h3 {
      margin: 2px 0 0;
      font-size: 17px;
      font-weight: 700;
      color: #141e33;
    }
    .feat-card p {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.46;
      color: #5b6880;
    }

    /* ── Slide 5: Pricing ── */
    .pricing-grid {
      display: grid;
      grid-template-columns: 0.9fr 1fr 1.18fr;
      gap: 20px;
      align-items: stretch;
    }
    .price-card {
      padding: 24px 24px;
      border-radius: 18px;
      border: 1px solid #dfe6f3;
      background: #f8fafd;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .price-card--vip {
      background: #ffffff;
      border: 1.5px solid #96b6f9;
    }
    .price-card--super {
      background: linear-gradient(155deg, #0d2563 0%, #1e4ed8 100%);
      border: 1.5px solid #1d4ed8;
      color: #ffffff;
      box-shadow: 0 14px 30px rgba(20, 52, 148, 0.22);
    }
    .price-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .price-top h3 {
      margin: 0;
      font-size: 19px;
      font-weight: 700;
    }
    .price-badge {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 700;
      background: #edf2ff;
      color: #1d4ed8;
      white-space: nowrap;
    }
    .price-card--super .price-badge {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }
    .price-val {
      font-size: 38px;
      font-weight: 700;
      line-height: 1.05;
      letter-spacing: -0.02em;
      color: #141e33;
    }
    .price-val small {
      font-size: 13.5px;
      font-weight: 400;
      color: #647189;
      letter-spacing: 0;
    }
    .price-card--super .price-val,
    .price-card--super .price-val small {
      color: #ffffff;
    }
    .price-card--super .price-val small {
      opacity: 0.82;
    }
    .price-ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 9px;
      font-size: 13.5px;
      line-height: 1.38;
      color: #36455f;
    }
    .price-card--super .price-ul {
      color: rgba(255, 255, 255, 0.94);
    }
    .price-ul li {
      display: grid;
      grid-template-columns: 18px 1fr;
      gap: 8px;
      align-items: start;
    }
    .price-ul svg {
      margin-top: 2px;
    }
    .price-banner {
      margin-top: 18px;
      padding: 15px 22px;
      border-radius: 14px;
      background: #edf2ff;
      border: 1px solid #d5e2ff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      font-size: 14px;
      color: #141e33;
    }
    .price-banner strong {
      color: #1032a5;
    }
    .price-banner-cta {
      white-space: nowrap;
      flex-shrink: 0;
      padding: 6px 14px;
      border-radius: 999px;
      background: #1d4ed8;
      color: #ffffff !important;
      font-size: 13px;
      font-weight: 700;
    }

    /* ── Slide 6: 3 Steps ── */
    .steps-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 22px;
    }
    .step-card {
      padding: 28px 26px;
      border-radius: 18px;
      background: #f7f9fd;
      border: 1px solid #e3e9f4;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .step-num {
      width: 40px;
      height: 40px;
      border-radius: 11px;
      background: #1d4ed8;
      color: #ffffff;
      display: grid;
      place-items: center;
      font-size: 18px;
      font-weight: 700;
    }
    .step-card h3 {
      margin: 2px 0 0;
      font-size: 19px;
      font-weight: 700;
      color: #141e33;
    }
    .step-card p {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: #5b6880;
    }
    .trial-bar {
      margin-top: 24px;
      padding: 22px 28px;
      border-radius: 16px;
      background: #edf2ff;
      border: 1px solid #cddcff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
    }
    .trial-bar .social-row {
      flex-wrap: nowrap;
      flex-shrink: 0;
    }
    .trial-bar > div > strong {
      display: block;
      font-size: 17px;
      color: #1032a5;
      margin-bottom: 4px;
    }
    .trial-bar > div > span {
      display: block;
      font-size: 14.5px;
      color: #25344f;
    }

    /* ── Slide 7: Contact ── */
    .contact-grid {
      position: relative;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
    }
    .contact-card {
      padding: 24px 26px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.24);
      display: grid;
      gap: 8px;
    }
    .contact-head {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.8);
    }
    .contact-card strong {
      font-size: 23px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .contact-card span {
      font-size: 13.5px;
      color: rgba(255, 255, 255, 0.82);
    }
  </style>
</head>
<body>

  <!-- SLIDE 1: COVER -->
  <section class="slide slide--hero">
    <div class="hero-glow"></div>
    <div class="hero-top">
      <div class="logo-pill"><img src="${logoPng}" alt="JOBX" /></div>
      <span class="hero-meta">HR შეთავაზება · 2026</span>
    </div>

    <div class="hero-body">
      ${socialPills(true)}
      <h1 class="hero-title">მეტი მიზნობრივი კანდიდატი<br/>თქვენს ვაკანსიებზე</h1>
      <p class="hero-lead">
        სუპერ VIP-ის <strong>${premiumPriceGEL} ₾ სრულად რეკლამას მოხმარდება</strong> — ვაკანსია ქვეყნდება JOBX.ge-ზე, LinkedIn-ზე, Facebook-სა და Instagram-ზე.
      </p>
    </div>

    <div class="hero-metrics">
      <div class="hero-metric">
        <strong>182,000+</strong>
        <span>თვიური ნახვა JOBX.ge-ზე</span>
      </div>
      <div class="hero-metric">
        <strong>100% რეკლამაზე</strong>
        <span>${premiumPriceGEL} ₾ სრულად თქვენი ვაკანსიის რეკლამაში</span>
      </div>
      <div class="hero-metric">
        <strong>4 არხი ერთ ფასში</strong>
        <span>JOBX · LinkedIn · Facebook · Instagram</span>
      </div>
    </div>
  </section>

  <!-- SLIDE 2: METRICS -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">ბოლო 30 დღის შედეგები</span>
      <h2 class="slide-title">JOBX.ge რეალურ ციფრებში</h2>
      <p class="slide-subtitle">აქტიური სამუშაოს მაძიებლები მთელი საქართველოდან.</p>
    </header>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--accent">
        <div class="kpi-value">182,000+</div>
        <div class="kpi-label">ვაკანსიის ნახვა</div>
        <div class="kpi-desc">რეალური თვიური ტრაფიკი</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">11,400+</div>
        <div class="kpi-label">გამოხმაურება</div>
        <div class="kpi-desc">CV, ზარი, ელფოსტა · 30 დღე</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">12,500+</div>
        <div class="kpi-label">აქტიური ვაკანსია</div>
        <div class="kpi-desc">2,680+ დამსაქმებელი</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">425+</div>
        <div class="kpi-label">CV ბაზა</div>
        <div class="kpi-desc">პირდაპირი წვდომა HR-ს</div>
      </div>
    </div>

    <div class="pill-strip">
      <div class="pill-item">
        <strong>ზუსტი ძიება</strong>
        <span>ქალაქი, ხელფასი, მეტრო, გრაფიკი და დისტანციური რეჟიმი.</span>
      </div>
      <div class="pill-item">
        <strong>სწრაფი CV გაგზავნა</strong>
        <span>1-კლიკიანი გამოხმაურება მობილურიდან — მეტი კანდიდატი.</span>
      </div>
      <div class="pill-item">
        <strong>ძლიერი მიმართულებები</strong>
        <span>გაყიდვები, ლოჯისტიკა, მომსახურება, მარკეტინგი, ადმინისტრაცია, IT.</span>
      </div>
    </div>

    ${slideFooter(2)}
  </section>

  <!-- SLIDE 3: SUPER VIP 100% AD SPEND + SOCIAL + CHART -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">სუპერ VIP · ${premiumPriceGEL} ₾</span>
      <h2 class="slide-title">თანხის 100% რეკლამას მოხმარდება + 3 სოციალური ქსელი</h2>
      <p class="slide-subtitle">იხდით მხოლოდ რეკლამის ბიუჯეტს — პლატფორმა და გავრცელება დამატებით ღირებულებად გრჩებათ.</p>
    </header>

    <div class="split-2">
      <div class="ad-card">
        <div>
          <span class="ad-top-tag">${ICONS.megaphone}<span>100% სარეკლამო ბიუჯეტი</span></span>
          <h3>რას იღებთ ${premiumPriceGEL} ₾ სუპერ VIP-ში</h3>
        </div>

        <ul class="ad-list">
          <li>
            <span class="ad-dot">${ICONS.check}</span>
            <span><strong>${premiumPriceGEL} ₾ სრულად რეკლამაზე</strong> — მთლიანად იხარჯება თქვენი ვაკანსიის მიზნობრივ რეკლამაში</span>
          </li>
          <li>
            <span class="ad-dot">${ICONS.check}</span>
            <span><strong>LinkedIn, Facebook და Instagram</strong> — ვაკანსია იტვირთება სამივე არხზეც</span>
          </li>
          <li>
            <span class="ad-dot">${ICONS.check}</span>
            <span><strong>საიტის თავში ფიქსაცია</strong> — ${premiumDays} დღით მთავარ გვერდსა და ძიებაში</span>
          </li>
          <li>
            <span class="ad-dot">${ICONS.check}</span>
            <span><strong>HR კაბინეტი და CV ბაზა</strong> — დამატებითი გადასახადის გარეშე</span>
          </li>
        </ul>

        ${socialPills(true)}
      </div>

      <div class="chart-card">
        <div>
          <h3>რეალური შედეგი 1 ვაკანსიაზე</h3>
          <p class="chart-sub">JOBX.ge-ს 30-დღიანი ფაქტობრივი მონაცემები</p>

          <div class="bars">
            <div>
              <div class="bar-head">
                <strong>ჩვეულებრივი (უფასო)</strong>
                <span>~10 ნახვა საშ.</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width: 4%;"></div></div>
            </div>

            <div>
              <div class="bar-head">
                <strong>VIP (${vipPriceGEL} ₾ / ${vipDays} დღე)</strong>
                <span>80–180 ნახვა</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--vip" style="width: 34%;"></div></div>
            </div>

            <div>
              <div class="bar-head">
                <strong>სუპერ VIP (${premiumPriceGEL} ₾ · 100% რეკლამა)</strong>
                <span>210 ნახვა საშ.</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--svip" style="width: 62%;"></div></div>
            </div>

            <div>
              <div class="bar-head">
                <strong>ტოპ სუპერ VIP შედეგები</strong>
                <span>388–566 ნახვა · 13–23 CV</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--top" style="width: 100%;"></div></div>
            </div>
          </div>
        </div>

        <p class="chart-foot">
          * ბოლო 30 დღის ფაქტობრივი შედარება JOBX.ge-ზე (საშ. 9.9 vs 210.4 ნახვა). შედეგი დამოკიდებულია პოზიციასა და ქალაქზე.
        </p>
      </div>
    </div>

    ${slideFooter(3)}
  </section>

  <!-- SLIDE 4: HR WORKSPACE -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">კომპანიის კაბინეტი</span>
      <h2 class="slide-title">ყველა HR ინსტრუმენტი ერთ სივრცეში</h2>
      <p class="slide-subtitle">შედის უფასოდ — კანდიდატების სწრაფი შერჩევისთვის.</p>
    </header>

    <div class="feat-grid">
      <div class="feat-card">
        <span class="feat-icon">${ICONS.users}</span>
        <h3>კანდიდატების სია</h3>
        <p>შემოსული CV-ები, სტატუსები და შიდა შენიშვნები ერთ კაბინეტში.</p>
      </div>
      <div class="feat-card">
        <span class="feat-icon">${ICONS.search}</span>
        <h3>წვდომა CV ბაზაზე</h3>
        <p>მოძებნეთ კანდიდატები პროფესიით და თავად მოიწვიეთ გასაუბრებაზე.</p>
      </div>
      <div class="feat-card">
        <span class="feat-icon">${ICONS.filter}</span>
        <h3>წინასწარი კითხვარი</h3>
        <p>2–3 საკვანძო კითხვა ავტომატურად ფილტრავს არამიზნობრივ CV-ებს.</p>
      </div>
      <div class="feat-card">
        <span class="feat-icon">${ICONS.message}</span>
        <h3>მზა შაბლონები</h3>
        <p>სწრაფი პასუხი და გასაუბრების დაგეგმვა ერთი კლიკით.</p>
      </div>
      <div class="feat-card">
        <span class="feat-icon">${ICONS.building}</span>
        <h3>ბრენდირებული გვერდი</h3>
        <p>ლოგო, ქავერი და ყველა ვაკანსია ერთ ბმულზე (jobx.ge/companies/...).</p>
      </div>
      <div class="feat-card">
        <span class="feat-icon">${ICONS.chart}</span>
        <h3>გუნდი და ანალიტიკა</h3>
        <p>რამდენიმე HR წევრი და ნახვების რეალური სტატისტიკა.</p>
      </div>
    </div>

    ${slideFooter(4)}
  </section>

  <!-- SLIDE 5: PRICING -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">ტარიფები</span>
      <h2 class="slide-title">მარტივი და გამჭვირვალე ფასები</h2>
      <p class="slide-subtitle">ოფიციალური ინვოისით გადახდა · ფარული ხარჯების გარეშე.</p>
    </header>

    <div class="pricing-grid">
      <div class="price-card">
        <div class="price-top">
          <h3>სტანდარტული</h3>
          <span class="price-badge">საბაზისო</span>
        </div>
        <div class="price-val">უფასო <small>/ ვადამდე</small></div>
        <ul class="price-ul">
          <li><span>•</span><span>განთავსება კატალოგში</span></li>
          <li><span>•</span><span>რეგისტრაციის გარეშე დამატება</span></li>
          <li><span>•</span><span>CV-ები ელფოსტაზე</span></li>
        </ul>
      </div>

      <div class="price-card price-card--vip">
        <div class="price-top">
          <h3>VIP</h3>
          <span class="price-badge">გამოყოფილი</span>
        </div>
        <div class="price-val">${vipPriceGEL} ₾ <small>/ ${vipDays} დღე</small></div>
        <ul class="price-ul">
          <li>${ICONS.check}<span>გამოყოფილი ბარათი ძიებაში</span></li>
          <li>${ICONS.check}<span>პროგნოზი: 80–180 ნახვა / 1 ვაკ.</span></li>
          <li>${ICONS.check}<span>კომპანიის კაბინეტი და CV ბაზა</span></li>
          <li>${ICONS.check}<span>წინასწარი კითხვარი</span></li>
          <li>${ICONS.check}<span>ოფიციალური ინვოისი</span></li>
        </ul>
      </div>

      <div class="price-card price-card--super">
        <div class="price-top">
          <h3>სუპერ VIP</h3>
          <span class="price-badge">100% რეკლამაზე</span>
        </div>
        <div class="price-val">${premiumPriceGEL} ₾ <small>/ ${premiumDays} დღე</small></div>
        <ul class="price-ul">
          <li>${ICONS.check}<span><strong>${premiumPriceGEL} ₾ სრულად მოხმარდება მიზნობრივ რეკლამას</strong></span></li>
          <li>${ICONS.check}<span><strong>ატვირთვა LinkedIn, Facebook და Instagram-ზეც</strong></span></li>
          <li>${ICONS.check}<span>ფიქსაცია მთავარი გვერდის თავში (${premiumDays} დღე)</span></li>
          <li>${ICONS.check}<span>საშუალო: 210+ ნახვა (ტოპები 388–566)</span></li>
          <li>${ICONS.check}<span>სრული HR კაბინეტი, CV ბაზა და ინვოისი</span></li>
        </ul>
      </div>
    </div>

    <div class="price-banner">
      <span><strong>ბევრი ვაკანსია გაქვთ?</strong> სცადეთ 1–2 პოზიციაზე სუპერ VIP (${premiumPriceGEL} ₾) და შემდეგ შეგირჩევთ თვიურ პაკეტს.</span>
      <span class="price-banner-cta">ინვოისი 1 წუთში</span>
    </div>

    ${slideFooter(5)}
  </section>

  <!-- SLIDE 6: 3 STEPS -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">დაწყება 2 წუთში</span>
      <h2 class="slide-title">როგორ ვუშვებთ თქვენს ვაკანსიას</h2>
      <p class="slide-subtitle">მუშაობს როგორც ახალ, ისე JOBX-ზე უკვე განთავსებულ ვაკანსიაზე.</p>
    </header>

    <div class="steps-grid">
      <div class="step-card">
        <span class="step-num">1</span>
        <h3>არჩევთ პოზიციას</h3>
        <p>გვიგზავნით ვაკანსიას WhatsApp-ში ან ირჩევთ უკვე გამოქვეყნებულს.</p>
      </div>
      <div class="step-card">
        <span class="step-num">2</span>
        <h3>იღებთ ინვოისს</h3>
        <p>1 წუთში გიგზავნით ოფიციალურ ონლაინ ინვოისს გადასარიცხად.</p>
      </div>
      <div class="step-card">
        <span class="step-num">3</span>
        <h3>ვუშვებთ 4 არხზე + რეკლამა</h3>
        <p>ვაკანსია ადის JOBX-ის თავში, იტვირთება LinkedIn/FB/IG-ზე და ეშვება ${premiumPriceGEL} ₾ რეკლამა.</p>
      </div>
    </div>

    <div class="trial-bar">
      <div>
        <strong>რისკის გარეშე ტესტი — 1 ვაკანსია ${premiumPriceGEL} ₾</strong>
        <span>მთელი თანხა იხარჯება თქვენი ვაკანსიის რეკლამაში. შედეგი ნახეთ და შემდეგ გადაწყვიტეთ.</span>
      </div>
      ${socialPills(false)}
    </div>

    ${slideFooter(6)}
  </section>

  <!-- SLIDE 7: CONTACT -->
  <section class="slide slide--hero">
    <div class="hero-glow"></div>
    <div class="hero-top">
      <div class="logo-pill"><img src="${logoPng}" alt="JOBX" /></div>
      <span class="hero-meta">jobx.ge</span>
    </div>

    <div class="hero-body">
      <h2 class="hero-title">დავიწყოთ 1 ვაკანსიით?</h2>
      <p class="hero-lead">მოგვწერეთ WhatsApp-ში ან დაგვირეკეთ — ინვოისს და განთავსებას რამდენიმე წუთში მოგიმზადებთ.</p>
    </div>

    <div class="contact-grid">
      <div class="contact-card">
        <span class="contact-head">${ICONS.phone}<span>ტელეფონი / WhatsApp</span></span>
        <strong>${invoiceContact.phone}</strong>
        <span>${invoiceContact.telephone}</span>
      </div>
      <div class="contact-card">
        <span class="contact-head">${ICONS.mail}<span>ელფოსტა</span></span>
        <strong>${invoiceContact.email}</strong>
        <span>ინვოისი 1 წუთში</span>
      </div>
      <div class="contact-card">
        <span class="contact-head">${ICONS.globe}<span>ვებგვერდი</span></span>
        <strong>jobx.ge/business</strong>
        <span>უფასო HR კაბინეტი</span>
      </div>
    </div>
  </section>

</body>
</html>`;
}

async function main() {
  const copyToDesktop = process.argv.includes('--desktop');
  const outDir = resolve(process.cwd(), 'outputs', 'presentations');
  await mkdir(outDir, { recursive: true });

  const htmlPath = resolve(outDir, 'JOBX-HR-პრეზენტაცია.html');
  const pdfName = 'JOBX-HR-პრეზენტაცია.pdf';
  const pdfPath = resolve(outDir, pdfName);

  const html = await buildHtml();
  await writeFile(htmlPath, html, 'utf8');

  const chrome = findChrome();
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--allow-file-access-from-files',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: 'pipe' },
  );

  let desktopFile: string | null = null;
  if (copyToDesktop) {
    const macUserDesktop = process.env.USER
      ? resolve('/Users', process.env.USER, 'Desktop')
      : '';
    const baseDesktop =
      macUserDesktop && existsSync(macUserDesktop)
        ? macUserDesktop
        : resolve(homedir(), 'Desktop');
    desktopFile = resolve(baseDesktop, pdfName);
    await copyFile(pdfPath, desktopFile);
  }

  console.log(
    JSON.stringify(
      {
        pdfPath,
        desktopFile,
        chrome,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
