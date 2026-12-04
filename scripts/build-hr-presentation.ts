/**
 * Builds a 16:9 PowerPoint-format PDF presentation for Georgian HR managers.
 * Uses JOBX's official FiraGO typeface, brand logo, and verified platform metrics.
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

async function buildHtml(): Promise<string> {
  const root = process.cwd();
  const [fontRegular, fontSemiBold, fontBold, logoPng] = await Promise.all([
    dataUri(resolve(root, 'public/fonts/FiraGO-Regular.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/fonts/FiraGO-SemiBold.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/fonts/FiraGO-Bold.woff2'), 'font/woff2'),
    dataUri(resolve(root, 'public/brand/jobx.png'), 'image/png'),
  ]);

  const slideFooter = (num: number) => `
    <footer class="slide-footer">
      <div class="slide-footer-brand">
        <img src="${logoPng}" alt="JOBX" class="footer-logo" />
        <span>jobx.ge · კომერციული შეთავაზება HR დეპარტამენტისთვის</span>
      </div>
      <span class="slide-num">${num} / 7</span>
    </footer>
  `;

  return `<!doctype html>
<html lang="ka">
<head>
  <meta charset="utf-8" />
  <title>JOBX — პრეზენტაცია დამსაქმებლებისთვის</title>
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
      color: #18243b;
      background: #ffffff;
    }

    .slide {
      position: relative;
      width: 1280px;
      height: 720px;
      padding: 44px 64px 76px;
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

    /* ── Cover & Closing dark hero slides ── */
    .slide--hero {
      background: linear-gradient(128deg, #0c2159 0%, #1640b8 54%, #1076d6 100%);
      color: #ffffff;
      padding: 56px 72px 64px;
      justify-content: space-between;
    }
    .hero-grid {
      position: absolute;
      inset: 0;
      background-image:
        radial-gradient(circle at 86% 18%, rgba(255, 255, 255, 0.14) 0, rgba(255, 255, 255, 0) 42%),
        radial-gradient(circle at 12% 92%, rgba(14, 141, 233, 0.32) 0, rgba(14, 141, 233, 0) 46%);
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
      border-radius: 14px;
      background: #ffffff;
      box-shadow: 0 10px 30px rgba(8, 22, 66, 0.22);
    }
    .logo-pill img {
      height: 30px;
      width: auto;
      display: block;
    }
    .hero-tag {
      padding: 8px 16px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.28);
      background: rgba(255, 255, 255, 0.1);
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.01em;
    }
    .hero-body {
      position: relative;
      display: grid;
      gap: 22px;
      margin: auto 0;
    }
    .hero-kicker {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      width: fit-content;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.16);
      font-size: 15px;
      font-weight: 600;
    }
    .hero-title {
      margin: 0;
      font-size: 52px;
      line-height: 1.16;
      font-weight: 700;
      letter-spacing: -0.015em;
    }
    .hero-lead {
      margin: 0;
      max-width: 920px;
      font-size: 22px;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.92);
      font-weight: 400;
    }
    .hero-pills {
      position: relative;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
    }
    .hero-pill {
      padding: 18px 22px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.22);
    }
    .hero-pill strong {
      display: block;
      font-size: 22px;
      font-weight: 700;
      margin-bottom: 4px;
    }
    .hero-pill span {
      display: block;
      font-size: 14px;
      line-height: 1.4;
      color: rgba(255, 255, 255, 0.86);
    }

    /* ── Standard content slides ── */
    .top-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 6px;
      background: linear-gradient(90deg, #1032a5 0%, #2457e6 55%, #0e8de9 100%);
    }
    .slide-header {
      margin-bottom: 20px;
    }
    .eyebrow {
      display: inline-block;
      margin-bottom: 10px;
      padding: 5px 12px;
      border-radius: 999px;
      background: #edf2ff;
      color: #1d4ed8;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }
    .slide-title {
      margin: 0;
      font-size: 34px;
      line-height: 1.22;
      font-weight: 700;
      color: #18243b;
    }
    .slide-subtitle {
      margin: 8px 0 0;
      font-size: 17px;
      line-height: 1.45;
      color: #53627c;
    }

    /* Footer */
    .slide-footer {
      position: absolute;
      bottom: 22px;
      left: 64px;
      right: 64px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 12px;
      border-top: 1px solid #e4e9f2;
      font-size: 13px;
      color: #6b7890;
    }
    .slide-footer-brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
    }
    .footer-logo {
      height: 18px;
      width: auto;
      display: block;
    }
    .slide-num {
      font-weight: 700;
      color: #18243b;
      font-variant-numeric: tabular-nums;
    }

    /* ── Slide 2: KPI grid ── */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 20px;
      margin-top: 6px;
    }
    .kpi-card {
      padding: 26px 24px;
      border-radius: 18px;
      background: #f6f8fc;
      border: 1px solid #e2e8f4;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .kpi-card--accent {
      background: linear-gradient(155deg, #1032a5 0%, #2457e6 100%);
      border-color: #1d4ed8;
      color: #ffffff;
    }
    .kpi-value {
      font-size: 40px;
      line-height: 1.08;
      font-weight: 700;
      color: #1d4ed8;
      font-variant-numeric: tabular-nums;
    }
    .kpi-card--accent .kpi-value {
      color: #ffffff;
    }
    .kpi-label {
      font-size: 16px;
      font-weight: 700;
      color: #18243b;
    }
    .kpi-card--accent .kpi-label {
      color: #ffffff;
    }
    .kpi-desc {
      font-size: 13.5px;
      line-height: 1.45;
      color: #53627c;
    }
    .kpi-card--accent .kpi-desc {
      color: rgba(255, 255, 255, 0.86);
    }

    .insight-strip {
      margin-top: 24px;
      padding: 24px 28px;
      border-radius: 18px;
      background: #edf2ff;
      border: 1px solid #d5e2ff;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
    }
    .insight-item strong {
      display: block;
      font-size: 16px;
      font-weight: 700;
      color: #1032a5;
      margin-bottom: 6px;
    }
    .insight-item p {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: #2f3e59;
    }

    /* ── Slide 3: Super VIP 100% Ad Spend Hero + Chart ── */
    .split-2 {
      display: grid;
      grid-template-columns: 1.06fr 0.94fr;
      gap: 24px;
      align-items: stretch;
    }
    .ad-hero-card {
      padding: 22px 26px;
      border-radius: 18px;
      background: linear-gradient(145deg, #0f296b 0%, #1f4fd4 100%);
      color: #ffffff;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .ad-badge {
      display: inline-flex;
      width: fit-content;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.18);
      font-size: 12.5px;
      font-weight: 700;
      margin-bottom: 10px;
    }
    .ad-hero-card h3 {
      margin: 0 0 14px;
      font-size: 24px;
      line-height: 1.24;
      font-weight: 700;
    }
    .ad-points {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 11px;
    }
    .ad-points li {
      display: grid;
      grid-template-columns: 26px 1fr;
      gap: 11px;
      align-items: start;
      font-size: 14px;
      line-height: 1.42;
      color: rgba(255, 255, 255, 0.92);
    }
    .ad-check {
      width: 24px;
      height: 24px;
      border-radius: 7px;
      background: rgba(255, 255, 255, 0.18);
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 13px;
    }
    .ad-note {
      margin-top: 14px;
      padding: 11px 14px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.12);
      border: 1px solid rgba(255, 255, 255, 0.22);
      font-size: 13.5px;
      line-height: 1.42;
      font-weight: 600;
    }

    .chart-card {
      padding: 22px 26px;
      border-radius: 18px;
      background: #f6f8fc;
      border: 1px solid #e2e8f4;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .chart-card h3 {
      margin: 0 0 4px;
      font-size: 19px;
      font-weight: 700;
      color: #18243b;
    }
    .chart-sub {
      margin: 0 0 14px;
      font-size: 13px;
      color: #606b7d;
    }
    .bars {
      display: grid;
      gap: 14px;
    }
    .bar-row-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      margin-bottom: 5px;
      font-size: 14px;
    }
    .bar-row-top strong {
      color: #18243b;
      font-weight: 700;
    }
    .bar-row-top span {
      color: #1d4ed8;
      font-weight: 700;
      white-space: nowrap;
    }
    .bar-track {
      height: 14px;
      border-radius: 999px;
      background: #e3e9f5;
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
    .chart-footnote {
      margin: 16px 0 0;
      padding-top: 12px;
      border-top: 1px solid #dde5f2;
      font-size: 12.5px;
      line-height: 1.45;
      color: #606b7d;
    }

    /* ── Slide 4: 2x3 HR Workspace features ── */
    .feat-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
      flex: 1;
    }
    .feat-card {
      padding: 22px 24px;
      border-radius: 16px;
      background: #f6f8fc;
      border: 1px solid #e2e8f4;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .feat-num {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: #edf2ff;
      color: #1d4ed8;
      display: grid;
      place-items: center;
      font-size: 15px;
      font-weight: 700;
    }
    .feat-card h3 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      color: #18243b;
    }
    .feat-card p {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: #53627c;
    }

    /* ── Slide 5: Pricing cards ── */
    .pricing-grid {
      display: grid;
      grid-template-columns: 0.92fr 1fr 1.15fr;
      gap: 20px;
      align-items: stretch;
    }
    .price-card {
      padding: 24px 26px;
      border-radius: 18px;
      border: 1px solid #dce4f3;
      background: #f8fafd;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .price-card--vip {
      background: #ffffff;
      border: 1.5px solid #93b4f8;
    }
    .price-card--super {
      background: linear-gradient(160deg, #0f296b 0%, #1e4ed8 100%);
      border: 1.5px solid #1d4ed8;
      color: #ffffff;
      box-shadow: 0 14px 32px rgba(24, 58, 160, 0.22);
    }
    .price-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
    }
    .price-head h3 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
    }
    .price-pill {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: #edf2ff;
      color: #1d4ed8;
    }
    .price-card--super .price-pill {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }
    .price-amount {
      font-size: 36px;
      font-weight: 700;
      line-height: 1.1;
      color: #18243b;
    }
    .price-amount small {
      font-size: 14px;
      font-weight: 400;
      color: #606b7d;
    }
    .price-card--super .price-amount,
    .price-card--super .price-amount small {
      color: #ffffff;
    }
    .price-card--super .price-amount small {
      opacity: 0.85;
    }
    .price-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      gap: 9px;
      font-size: 14px;
      line-height: 1.42;
      color: #36455f;
    }
    .price-card--super .price-list {
      color: rgba(255, 255, 255, 0.94);
    }
    .price-list li {
      display: grid;
      grid-template-columns: 18px 1fr;
      gap: 8px;
    }
    .price-banner {
      margin-top: 18px;
      padding: 16px 22px;
      border-radius: 14px;
      background: #edf2ff;
      border: 1px solid #d5e2ff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
      font-size: 14.5px;
      color: #18243b;
    }
    .price-banner > strong {
      color: #1032a5;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .price-banner span strong {
      color: #1032a5;
    }

    /* ── Slide 6: 3 steps ── */
    .steps-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 22px;
      margin-top: 8px;
    }
    .step-card {
      padding: 28px 26px;
      border-radius: 18px;
      background: #f6f8fc;
      border: 1px solid #e2e8f4;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .step-circle {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: #1d4ed8;
      color: #ffffff;
      display: grid;
      place-items: center;
      font-size: 20px;
      font-weight: 700;
    }
    .step-card h3 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      color: #18243b;
    }
    .step-card p {
      margin: 0;
      font-size: 14.5px;
      line-height: 1.55;
      color: #53627c;
    }
    .trust-box {
      margin-top: 24px;
      padding: 24px 28px;
      border-radius: 18px;
      background: #edf2ff;
      border: 1.5px solid #c7d9ff;
      display: grid;
      gap: 6px;
    }
    .trust-box strong {
      font-size: 18px;
      color: #1032a5;
    }
    .trust-box p {
      margin: 0;
      font-size: 15.5px;
      line-height: 1.55;
      color: #24334d;
    }

    /* ── Slide 7: Closing Contact ── */
    .contact-grid {
      position: relative;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 18px;
    }
    .contact-card {
      padding: 24px 26px;
      border-radius: 18px;
      background: rgba(255, 255, 255, 0.13);
      border: 1px solid rgba(255, 255, 255, 0.25);
    }
    .contact-card small {
      display: block;
      font-size: 13px;
      color: rgba(255, 255, 255, 0.78);
      margin-bottom: 8px;
      font-weight: 600;
    }
    .contact-card strong {
      display: block;
      font-size: 23px;
      font-weight: 700;
      color: #ffffff;
      margin-bottom: 4px;
    }
    .contact-card span {
      display: block;
      font-size: 14px;
      color: rgba(255, 255, 255, 0.85);
    }
  </style>
</head>
<body>

  <!-- SLIDE 1: COVER -->
  <section class="slide slide--hero">
    <div class="hero-grid"></div>
    <div class="hero-top">
      <div class="logo-pill">
        <img src="${logoPng}" alt="JOBX" />
      </div>
      <span class="hero-tag">შეთავაზება HR დეპარტამენტისთვის · 2026</span>
    </div>

    <div class="hero-body">
      <span class="hero-kicker">დამსაქმებლებისთვის · jobx.ge</span>
      <h1 class="hero-title">მეტი მიზნობრივი კანდიდატი<br/>თქვენს ვაკანსიებზე</h1>
      <p class="hero-lead">
        განათავსეთ ვაკანსია JOBX.ge-ზე — <strong>სუპერ VIP პაკეტის (${premiumPriceGEL} ₾) თანხა სრულად მოხმარდება თქვენი ვაკანსიის მიზნობრივ რეკლამას</strong>, ხოლო საიტის თავში ფიქსაცია, კომპანიის კაბინეტი და CV ბაზა დამატებითი გადასახადის გარეშე გრჩებათ.
      </p>
    </div>

    <div class="hero-pills">
      <div class="hero-pill">
        <strong>182,000+</strong>
        <span>ვაკანსიის ნახვა ბოლო 30 დღეში</span>
      </div>
      <div class="hero-pill">
        <strong>100% რეკლამაზე</strong>
        <span>სუპერ VIP-ის ${premiumPriceGEL} ₾ სრულად თქვენი ვაკანსიის რეკლამაში</span>
      </div>
      <div class="hero-pill">
        <strong>20 ₾ / 50 ₾</strong>
        <span>გამჭვირვალე ფასები 30 დღით, ინვოისით გადახდა</span>
      </div>
    </div>
  </section>

  <!-- SLIDE 2: PLATFORM METRICS -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">პლატფორმის მასშტაბი</span>
      <h2 class="slide-title">JOBX.ge რეალურ ციფრებში (ბოლო 30 დღე)</h2>
      <p class="slide-subtitle">სამუშაოს მაძიებლები ყოველდღიურად ეძებენ და აგზავნიან რეზიუმეებს პირდაპირ JOBX.ge-დან.</p>
    </header>

    <div class="kpi-grid">
      <div class="kpi-card kpi-card--accent">
        <div class="kpi-value">182,000+</div>
        <div class="kpi-label">ვაკანსიის ნახვა</div>
        <div class="kpi-desc">რეალური თვიური ინტერესი თბილისში, ბათუმში, ქუთაისსა და რეგიონებში.</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">11,400+</div>
        <div class="kpi-label">აქტიური გამოხმაურება</div>
        <div class="kpi-desc">CV-ის გაგზავნა, ზარი, ელფოსტა და აპლიკაციაზე გადასვლა 30 დღეში.</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">12,500+</div>
        <div class="kpi-label">აქტიური ვაკანსია</div>
        <div class="kpi-desc">2,680+ დამსაქმებლის განცხადება ერთ სივრცეში, მაღალი Google ტრაფიკით.</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value">425+</div>
        <div class="kpi-label">რეზიუმე CV ბაზაში</div>
        <div class="kpi-desc">აქტიური კანდიდატების რეზიუმეები, რომლებზეც HR-ს პირდაპირი წვდომა აქვს.</div>
      </div>
    </div>

    <div class="insight-strip">
      <div class="insight-item">
        <strong>სწრაფი და ზუსტი ფილტრაცია</strong>
        <p>კანდიდატები პოულობენ ვაკანსიას ხელფასის, ქალაქის, მეტროს სადგურის, გრაფიკის და დისტანციური რეჟიმის მიხედვით.</p>
      </div>
      <div class="insight-item">
        <strong>1-კლიკიანი გამოხმაურება</strong>
        <p>მობილურზე მორგებული გამოცდილება და სწრაფი გაგზავნა ზრდის დასრულებული აპლიკაციების რაოდენობას.</p>
      </div>
      <div class="insight-item">
        <strong>მიზნობრივი აუდიტორია</strong>
        <p>განსაკუთრებით ძლიერი შედეგი გვაქვს გაყიდვების, ლოჯისტიკის, მომსახურების, მარკეტინგის, ადმინისტრაციის და IT მიმართულებით.</p>
      </div>
    </div>

    ${slideFooter(2)}
  </section>

  <!-- SLIDE 3: SUPER VIP 100% AD SPEND + REAL DATA -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">რატომ სუპერ VIP</span>
      <h2 class="slide-title">სუპერ VIP (${premiumPriceGEL} ₾) — თანხის 100% სრულად რეკლამას მოხმარდება</h2>
      <p class="slide-subtitle">სხვა საიტებისგან განსხვავებით, თქვენ არ იხდით მხოლოდ ტექსტის დადებაში — მთელი ბიუჯეტი მიდის კანდიდატების მოზიდვაზე.</p>
    </header>

    <div class="split-2">
      <div class="ad-hero-card">
        <div>
          <span class="ad-badge">100% მიზნობრივ რეკლამაზე</span>
          <h3>${premiumPriceGEL} ₾ სრულად იხარჯება თქვენი ვაკანსიის რეკლამაში</h3>
          <ul class="ad-points">
            <li>
              <span class="ad-check">1</span>
              <span><strong>სრული სარეკლამო ბიუჯეტი:</strong> გადახდილი ${premiumPriceGEL} ₾-ის 100% მიიმართება თქვენი კონკრეტული ვაკანსიის მიზნობრივ რეკლამაზე შესაბამის აუდიტორიასთან.</span>
            </li>
            <li>
              <span class="ad-check">2</span>
              <span><strong>საიტის თავში ფიქსაცია ${premiumDays} დღით:</strong> განცხადება გამოყოფილია მთავარ გვერდზე და კატეგორიის თავში — ჩვეულებრივ სიაში არ იძირება.</span>
            </li>
            <li>
              <span class="ad-check">3</span>
              <span><strong>კომპანიის კაბინეტი და CV ბაზა უფასოდ:</strong> კანდიდატების მართვა, შეკითხვები და CV ბაზა შედის ყოველგვარი დამატებითი გადასახადის გარეშე.</span>
            </li>
          </ul>
        </div>
        <div class="ad-note">
          მოკლედ: რეკლამის ბიუჯეტი სრულად თქვენს ვაკანსიაზე მუშაობს, ხოლო JOBX-ზე სუპერ VIP პოზიცია და HR კაბინეტი დამატებით ღირებულებად გრჩებათ.
        </div>
      </div>

      <div class="chart-card">
        <div>
          <h3>რეალური შედეგი 1 ვაკანსიაზე (30 დღე)</h3>
          <p class="chart-sub">JOBX.ge-ს ფაქტობრივი ანალიტიკის შედარება</p>

          <div class="bars">
            <div>
              <div class="bar-row-top">
                <strong>ჩვეულებრივი განთავსება (უფასო)</strong>
                <span>~10 ნახვა საშ.</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width: 4%;"></div></div>
            </div>

            <div>
              <div class="bar-row-top">
                <strong>VIP განთავსება (${vipPriceGEL} ₾ / ${vipDays} დღე)</strong>
                <span>80–180 ნახვა (პროგნოზი)</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--vip" style="width: 34%;"></div></div>
            </div>

            <div>
              <div class="bar-row-top">
                <strong>სუპერ VIP (${premiumPriceGEL} ₾ · 100% რეკლამა)</strong>
                <span>210 ნახვა საშ. (ფაქტობრივი)</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--svip" style="width: 62%;"></div></div>
            </div>

            <div>
              <div class="bar-row-top">
                <strong>ტოპ სუპერ VIP შედეგები</strong>
                <span>388–566 ნახვა · 13–23 ქმედება</span>
              </div>
              <div class="bar-track"><div class="bar-fill bar-fill--top" style="width: 100%;"></div></div>
            </div>
          </div>
        </div>

        <p class="chart-footnote">
          * ჩვეულებრივი და სუპერ VIP მაჩვენებლები დათვლილია JOBX.ge-ს ბოლო 30 დღის რეალური ბაზიდან (საშ. 9.9 vs 210.4 ნახვა). კონკრეტული შედეგი დამოკიდებულია პოზიციაზე, ქალაქსა და ანაზღაურებაზე.
        </p>
      </div>
    </div>

    ${slideFooter(3)}
  </section>

  <!-- SLIDE 4: COMPANY WORKSPACE FOR HR -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">HR ინსტრუმენტები</span>
      <h2 class="slide-title">რას იღებს HR გუნდი კომპანიის კაბინეტში</h2>
      <p class="slide-subtitle">ყველაფერი, რაც საჭიროა კანდიდატების სწრაფად შესარჩევად — ერთ მარტივ სივრცეში.</p>
    </header>

    <div class="feat-grid">
      <div class="feat-card">
        <span class="feat-num">01</span>
        <h3>კანდიდატების ერთიანი სია</h3>
        <p>ყველა შემოსული CV თავს იყრის ერთ კაბინეტში. ცვლით სტატუსებს (ახალი, გასაუბრება, შერჩეული, უარი) და ამატებთ შიდა შენიშვნებს.</p>
      </div>
      <div class="feat-card">
        <span class="feat-num">02</span>
        <h3>პირდაპირი წვდომა CV ბაზაზე</h3>
        <p>არ ელოდებით მხოლოდ გამოხმაურებას — თვითონ ეძებთ კანდიდატებს პროფესიითა და ქალაქით და უგზავნით მოწვევას.</p>
      </div>
      <div class="feat-card">
        <span class="feat-num">03</span>
        <h3>წინასწარი კითხვარი</h3>
        <p>ვაკანსიას ამატებთ 2–3 საკვანძო კითხვას (გამოცდილება, ენები, გრაფიკი), რაც ავტომატურად ფილტრავს არამიზნობრივ CV-ებს.</p>
      </div>
      <div class="feat-card">
        <span class="feat-num">04</span>
        <h3>მზა შაბლონები და გასაუბრება</h3>
        <p>ინახავთ ხშირ შეტყობინებებს და ერთი კლიკით უკავშირდებით კანდიდატებს გასაუბრების დასაგეგმად.</p>
      </div>
      <div class="feat-card">
        <span class="feat-num">05</span>
        <h3>ბრენდირებული კომპანიის გვერდი</h3>
        <p>თქვენი ლოგო, ქავერი, კომპანიის აღწერა და ყველა აქტიური ვაკანსია ერთ სუფთა ბმულზე (jobx.ge/companies/...).</p>
      </div>
      <div class="feat-card">
        <span class="feat-num">06</span>
        <h3>გუნდის წვდომა და ანალიტიკა</h3>
        <p>ამატებთ HR გუნდის წევრებს ერთ ანგარიშზე და რეალურ დროში აკვირდებით თითოეული ვაკანსიის ნახვებსა და გამოხმაურებებს.</p>
      </div>
    </div>

    ${slideFooter(4)}
  </section>

  <!-- SLIDE 5: PRICING -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">გამჭვირვალე ტარიფები</span>
      <h2 class="slide-title">მარტივი პაკეტები — ფარული ხარჯების გარეშე</h2>
      <p class="slide-subtitle">აირჩიეთ სასურველი ფორმატი; გადახდა შესაძლებელია ოფიციალური ინვოისით საბანკო გადარიცხვით.</p>
    </header>

    <div class="pricing-grid">
      <div class="price-card">
        <div class="price-head">
          <h3>სტანდარტული</h3>
          <span class="price-pill">საბაზისო</span>
        </div>
        <div class="price-amount">უფასო <small>/ ვაკანსიის ვადამდე</small></div>
        <ul class="price-list">
          <li><span>•</span><span>განთავსება საერთო კატალოგში</span></li>
          <li><span>•</span><span>სწრაფი დამატება რეგისტრაციის გარეშე</span></li>
          <li><span>•</span><span>კანდიდატების CV-ები ელფოსტაზე</span></li>
          <li><span>•</span><span>საბაზისო ხილვადობა (სიაში ქვემოთ გადადის)</span></li>
        </ul>
      </div>

      <div class="price-card price-card--vip">
        <div class="price-head">
          <h3>VIP განთავსება</h3>
          <span class="price-pill">გამოყოფილი</span>
        </div>
        <div class="price-amount">${vipPriceGEL} ₾ <small>/ ${vipDays} დღე</small></div>
        <ul class="price-list">
          <li><span>✓</span><span>გამოყოფილი ბარათი ძიებასა და კატეგორიაში</span></li>
          <li><span>✓</span><span>მოსალოდნელი შედეგი: 80–180 ნახვა / 1 ვაკ.</span></li>
          <li><span>✓</span><span>კომპანიის კაბინეტი და CV ბაზაზე წვდომა</span></li>
          <li><span>✓</span><span>წინასწარი კითხვარი კანდიდატებისთვის</span></li>
          <li><span>✓</span><span>ოფიციალური ინვოისი საბანკო გადარიცხვისთვის</span></li>
        </ul>
      </div>

      <div class="price-card price-card--super">
        <div class="price-head">
          <h3>სუპერ VIP</h3>
          <span class="price-pill">100% რეკლამაზე</span>
        </div>
        <div class="price-amount">${premiumPriceGEL} ₾ <small>/ ${premiumDays} დღე</small></div>
        <ul class="price-list">
          <li><span>✓</span><span><strong>${premiumPriceGEL} ₾ სრულად მოხმარდება თქვენი ვაკანსიის მიზნობრივ რეკლამას</strong></span></li>
          <li><span>✓</span><span>ფიქსაცია მთავარი გვერდისა და ძიების თავში (${premiumDays} დღე)</span></li>
          <li><span>✓</span><span>რეალური საშუალო: 210+ ნახვა (ტოპები 388–566 ნახვა)</span></li>
          <li><span>✓</span><span>სრული კომპანიის კაბინეტი, CV ბაზა და ბრენდირებული გვერდი</span></li>
          <li><span>✓</span><span>ოფიციალური ინვოისი და პრიორიტეტული მხარდაჭერა</span></li>
        </ul>
      </div>
    </div>

    <div class="price-banner">
      <span><strong>ბევრ კადრს ეძებთ თვეში?</strong> დაიწყეთ 1–2 მთავარი პოზიციის სატესტო სუპერ VIP გაშვებით (${premiumPriceGEL} ₾/ვაკ.) და შედეგის ნახვის შემდეგ შეგირჩევთ თვიურ პაკეტს.</span>
      <strong>ინვოისი 1 წუთში</strong>
    </div>

    ${slideFooter(5)}
  </section>

  <!-- SLIDE 6: HOW TO START -->
  <section class="slide">
    <div class="top-bar"></div>
    <header class="slide-header">
      <span class="eyebrow">დაწყების პროცესი</span>
      <h2 class="slide-title">როგორ იწყებთ 2 წუთში — ზედმეტი ბიუროკრატიის გარეშე</h2>
      <p class="slide-subtitle">შეგიძლიათ გააძლიეროთ როგორც ახალი, ისე JOBX-ზე უკვე არსებული თქვენი ვაკანსია.</p>
    </header>

    <div class="steps-grid">
      <div class="step-card">
        <span class="step-circle">1</span>
        <h3>არჩევთ ვაკანსიას</h3>
        <p>გვიგზავნით ახალ ვაკანსიას WhatsApp-ში/მეილზე ან გვეუბნებით უკვე გამოქვეყნებულ პოზიციას, რომელზეც სწრაფად გჭირდებათ კადრი.</p>
      </div>
      <div class="step-card">
        <span class="step-circle">2</span>
        <h3>გიგზავნით ინვოისს</h3>
        <p>1 წუთში გაწვდით ოფიციალურ ონლაინ ინვოისს (jobx.ge/invoices/...) კომპანიის რეკვიზიტებით — საბანკო გადარიცხვისთვის.</p>
      </div>
      <div class="step-card">
        <span class="step-circle">3</span>
        <h3>ვუშვებთ რეკლამას და სუპერ VIP-ს</h3>
        <p>ჩარიცხვისთანავე ვაკანსია ადის საიტის თავში, ვუშვებთ ${premiumPriceGEL} ₾-ის მიზნობრივ რეკლამას და კანდიდატები პირდაპირ თქვენთან შემოდიან.</p>
      </div>
    </div>

    <div class="trust-box">
      <strong>რისკის გარეშე პირველი ნაბიჯი</strong>
      <p>
        არ არის საჭირო წინასწარი გრძელვადიანი ხელშეკრულება ან დიდი ბიუჯეტი. სცადეთ მხოლოდ <strong>1 ყველაზე პრიორიტეტულ პოზიციაზე ${premiumPriceGEL} ₾-ად</strong> (რომელიც სრულად რეკლამას მოხმარდება) და შედეგის მიხედვით გადაწყვიტეთ შემდეგი ნაბიჯი.
      </p>
    </div>

    ${slideFooter(6)}
  </section>

  <!-- SLIDE 7: CLOSING CONTACT -->
  <section class="slide slide--hero">
    <div class="hero-grid"></div>
    <div class="hero-top">
      <div class="logo-pill">
        <img src="${logoPng}" alt="JOBX" />
      </div>
      <span class="hero-tag">jobx.ge</span>
    </div>

    <div class="hero-body">
      <span class="hero-kicker">დაგვიკავშირდით</span>
      <h2 class="hero-title">მზად ხართ მიიღოთ მეტი<br/>შესაბამისი კანდიდატი?</h2>
      <p class="hero-lead">
        მოგვწერეთ WhatsApp-ში ან დაგვირეკეთ — ვაკანსიას, სუპერ VIP განთავსებას და ოფიციალურ ინვოისს რამდენიმე წუთში გაგიმზადებთ.
      </p>
    </div>

    <div class="contact-grid">
      <div class="contact-card">
        <small>ტელეფონი / WhatsApp</small>
        <strong>${invoiceContact.phone}</strong>
        <span>${invoiceContact.telephone} · სწრაფი პასუხი</span>
      </div>
      <div class="contact-card">
        <small>ელფოსტა და ინვოისები</small>
        <strong>${invoiceContact.email}</strong>
        <span>ოფიციალური ინვოისი 1 წუთში</span>
      </div>
      <div class="contact-card">
        <small>ვებგვერდი და კაბინეტი</small>
        <strong>jobx.ge/business</strong>
        <span>უფასო რეგისტრაცია დამსაქმებლებისთვის</span>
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
