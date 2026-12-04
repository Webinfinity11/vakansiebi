import { deflateRawSync } from 'node:zlib';

const EMU_PER_PX = 9525; // 1280px = 12,192,000 EMU (13.333in), 720px = 6,858,000 EMU (7.5in)
const SLIDE_CX = 1280 * EMU_PER_PX;
const SLIDE_CY = 720 * EMU_PER_PX;

export type PptxAlign = 'l' | 'ctr' | 'r';
export type PptxValign = 't' | 'ctr' | 'b';

export type PptxRun = {
  text: string;
  size?: number; // pt
  bold?: boolean;
  color?: string; // 6-char hex without #
  font?: string;
};

export type PptxParagraph = {
  runs: readonly PptxRun[];
  align?: PptxAlign;
  spaceAfterPt?: number;
  lineSpacingPct?: number; // e.g. 125 = 125%
};

export type PptxRectElement = {
  kind: 'rect';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string; // 6-char hex
  fillAlpha?: number; // 0-100
  gradient?: { from: string; to: string; angleDeg?: number };
  borderColor?: string;
  borderAlpha?: number;
  borderWidthPt?: number;
  radius?: number; // roundRect adj (0-50000, default 0 = straight rect)
};

export type PptxTextElement = {
  kind: 'text';
  x: number;
  y: number;
  w: number;
  h: number;
  paragraphs: readonly PptxParagraph[];
  valign?: PptxValign;
  padX?: number; // px
  padY?: number; // px
  fill?: string;
  fillAlpha?: number;
  borderColor?: string;
  borderAlpha?: number;
  borderWidthPt?: number;
  radius?: number;
};

export type PptxImageElement = {
  kind: 'image';
  mediaKey: string;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type PptxElement = PptxRectElement | PptxTextElement | PptxImageElement;

export type PptxSlide = {
  background:
    | { type: 'solid'; color: string }
    | { type: 'gradient'; from: string; mid?: string; to: string; angleDeg?: number };
  elements: readonly PptxElement[];
};

export type PptxMedia = {
  key: string;
  fileName: string; // e.g. "jobx.png"
  contentType: string; // e.g. "image/png"
  data: Buffer;
};

// Standard CRC32 table for ZIP generation
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZip(entries: readonly { name: string; data: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed);
    const crc = crc32(uncompressed);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x5421, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(uncompressed.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(uncompressed.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(value: string): string {
  let clean = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code !== 0x7f)
    ) {
      clean += value[i];
    }
  }
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function emu(px: number): number {
  return Math.round(px * EMU_PER_PX);
}

function colorXml(hex: string, alphaPct?: number): string {
  const clean = hex.replace(/^#/, '').toUpperCase();
  if (alphaPct !== undefined && alphaPct < 100) {
    const val = Math.max(0, Math.min(100000, Math.round(alphaPct * 1000)));
    return `<a:srgbClr val="${clean}"><a:alpha val="${val}"/></a:srgbClr>`;
  }
  return `<a:srgbClr val="${clean}"/>`;
}

function fillXml(el: {
  fill?: string;
  fillAlpha?: number;
  gradient?: { from: string; to: string; angleDeg?: number };
}): string {
  if (el.gradient) {
    const ang = Math.round((el.gradient.angleDeg ?? 135) * 60000);
    return `<a:gradFill><a:gsLst><a:gs pos="0">${colorXml(el.gradient.from)}</a:gs><a:gs pos="100000">${colorXml(el.gradient.to)}</a:gs></a:gsLst><a:lin ang="${ang}" scaled="1"/></a:gradFill>`;
  }
  if (el.fill) {
    return `<a:solidFill>${colorXml(el.fill, el.fillAlpha)}</a:solidFill>`;
  }
  return '<a:noFill/>';
}

function lineXml(el: {
  borderColor?: string;
  borderAlpha?: number;
  borderWidthPt?: number;
}): string {
  if (!el.borderColor) return '<a:ln><a:noFill/></a:ln>';
  const w = Math.round((el.borderWidthPt ?? 1) * 12700);
  return `<a:ln w="${w}"><a:solidFill>${colorXml(el.borderColor, el.borderAlpha)}</a:solidFill></a:ln>`;
}

function geomXml(radius?: number): string {
  if (radius && radius > 0) {
    return `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(radius)}"/></a:avLst></a:prstGeom>`;
  }
  return '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
}

function paragraphsXml(paragraphs: readonly PptxParagraph[]): string {
  return paragraphs
    .map((p) => {
      const algn = p.align ? ` algn="${p.align}"` : '';
      const lnSpc = p.lineSpacingPct
        ? `<a:lnSpc><a:spcPct val="${Math.round(p.lineSpacingPct * 1000)}"/></a:lnSpc>`
        : '';
      const spcAft =
        p.spaceAfterPt !== undefined
          ? `<a:spcAft><a:spcPts val="${Math.round(p.spaceAfterPt * 100)}"/></a:spcAft>`
          : '';
      const pPr = algn || lnSpc || spcAft ? `<a:pPr${algn}>${lnSpc}${spcAft}</a:pPr>` : '';

      const runsXml = p.runs
        .map((r) => {
          const sz = Math.round((r.size ?? 14) * 100);
          const b = r.bold ? ' b="1"' : '';
          const font = escapeXml(r.font || 'FiraGO');
          const clr = colorXml(r.color || '141E33');
          return `<a:r><a:rPr lang="ka-GE" sz="${sz}"${b} dirty="0"><a:solidFill>${clr}</a:solidFill><a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface="${font}"/></a:rPr><a:t>${escapeXml(r.text)}</a:t></a:r>`;
        })
        .join('');

      return `<a:p>${pPr}${runsXml}<a:endParaRPr lang="ka-GE" sz="1200" dirty="0"/></a:p>`;
    })
    .join('');
}

function buildSlideXml(
  slide: PptxSlide,
  mediaMap: ReadonlyMap<string, PptxMedia>,
): { xml: string; relsXml: string } {
  const imageRels: { rId: string; target: string }[] = [];
  const mediaRelByKey = new Map<string, string>();
  let nextRel = 2; // rId1 is slideLayout1.xml
  let shapeId = 2;

  const shapes: string[] = [];

  for (const el of slide.elements) {
    if (el.kind === 'rect') {
      const id = shapeId++;
      shapes.push(
        `<p:sp>
          <p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
          <p:spPr>
            <a:xfrm><a:off x="${emu(el.x)}" y="${emu(el.y)}"/><a:ext cx="${emu(el.w)}" cy="${emu(el.h)}"/></a:xfrm>
            ${geomXml(el.radius)}
            ${fillXml(el)}
            ${lineXml(el)}
          </p:spPr>
        </p:sp>`,
      );
    } else if (el.kind === 'text') {
      const id = shapeId++;
      const lIns = emu(el.padX ?? 0);
      const tIns = emu(el.padY ?? 0);
      const anchor = el.valign ?? 't';
      const isBox = !el.fill && !el.borderColor;
      shapes.push(
        `<p:sp>
          <p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr${isBox ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr>
          <p:spPr>
            <a:xfrm><a:off x="${emu(el.x)}" y="${emu(el.y)}"/><a:ext cx="${emu(el.w)}" cy="${emu(el.h)}"/></a:xfrm>
            ${geomXml(el.radius)}
            ${fillXml(el)}
            ${lineXml(el)}
          </p:spPr>
          <p:txBody>
            <a:bodyPr wrap="square" lIns="${lIns}" tIns="${tIns}" rIns="${lIns}" bIns="${tIns}" anchor="${anchor}"><a:noAutofit/></a:bodyPr>
            <a:lstStyle/>
            ${paragraphsXml(el.paragraphs)}
          </p:txBody>
        </p:sp>`,
      );
    } else if (el.kind === 'image') {
      const media = mediaMap.get(el.mediaKey);
      if (!media) continue;
      let rId = mediaRelByKey.get(el.mediaKey);
      if (!rId) {
        rId = `rId${nextRel++}`;
        mediaRelByKey.set(el.mediaKey, rId);
        imageRels.push({ rId, target: `../media/${media.fileName}` });
      }
      const id = shapeId++;
      shapes.push(
        `<p:pic>
          <p:nvPicPr><p:cNvPr id="${id}" name="Image ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
          <p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
          <p:spPr>
            <a:xfrm><a:off x="${emu(el.x)}" y="${emu(el.y)}"/><a:ext cx="${emu(el.w)}" cy="${emu(el.h)}"/></a:xfrm>
            <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
          </p:spPr>
        </p:pic>`,
      );
    }
  }

  let bgXml: string;
  if (slide.background.type === 'gradient') {
    const ang = Math.round((slide.background.angleDeg ?? 130) * 60000);
    const midStop = slide.background.mid
      ? `<a:gs pos="55000">${colorXml(slide.background.mid)}</a:gs>`
      : '';
    bgXml = `<p:bg><p:bgPr><a:gradFill><a:gsLst><a:gs pos="0">${colorXml(slide.background.from)}</a:gs>${midStop}<a:gs pos="100000">${colorXml(slide.background.to)}</a:gs></a:gsLst><a:lin ang="${ang}" scaled="1"/></a:gradFill><a:effectLst/></p:bgPr></p:bg>`;
  } else {
    bgXml = `<p:bg><p:bgPr><a:solidFill>${colorXml(slide.background.color)}</a:solidFill><a:effectLst/></p:bgPr></p:bg>`;
  }

  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    ${bgXml}
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapes.join('')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  ${imageRels
    .map(
      (r) =>
        `<Relationship Id="${r.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${escapeXml(r.target)}"/>`,
    )
    .join('')}
</Relationships>`;

  return { xml, relsXml };
}

function themeXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="JOBX Theme">
  <a:themeElements>
    <a:clrScheme name="JOBX">
      <a:dk1><a:srgbClr val="141E33"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1032A5"/></a:dk2>
      <a:lt2><a:srgbClr val="F7F9FD"/></a:lt2>
      <a:accent1><a:srgbClr val="1D4ED8"/></a:accent1>
      <a:accent2><a:srgbClr val="0E8DE9"/></a:accent2>
      <a:accent3><a:srgbClr val="059669"/></a:accent3>
      <a:accent4><a:srgbClr val="5B6880"/></a:accent4>
      <a:accent5><a:srgbClr val="3B82F6"/></a:accent5>
      <a:accent6><a:srgbClr val="1032A5"/></a:accent6>
      <a:hlink><a:srgbClr val="1D4ED8"/></a:hlink>
      <a:folHlink><a:srgbClr val="1032A5"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="JOBX">
      <a:majorFont><a:latin typeface="FiraGO"/><a:ea typeface="FiraGO"/><a:cs typeface="FiraGO"/></a:majorFont>
      <a:minorFont><a:latin typeface="FiraGO"/><a:ea typeface="FiraGO"/><a:cs typeface="FiraGO"/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="JOBX">
      <a:fillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
      </a:effectStyleLst>
      <a:bgFillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;
}

export function createPptxDeck(
  slides: readonly PptxSlide[],
  media: readonly PptxMedia[] = [],
): Buffer {
  const mediaMap = new Map(media.map((m) => [m.key, m]));
  const entries: { name: string; data: Buffer }[] = [];

  const slideMasterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;

  const slideMasterRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;

  const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

  const slideLayoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;

  for (let i = 0; i < slides.length; i++) {
    const num = i + 1;
    const { xml, relsXml } = buildSlideXml(slides[i], mediaMap);
    entries.push(
      { name: `ppt/slides/slide${num}.xml`, data: Buffer.from(xml, 'utf8') },
      { name: `ppt/slides/_rels/slide${num}.xml.rels`, data: Buffer.from(relsXml, 'utf8') },
    );
  }

  for (const m of media) {
    entries.push({ name: `ppt/media/${m.fileName}`, data: m.data });
  }

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>
    ${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join('')}
  </p:sldIdLst>
  <p:sldSz cx="${SLIDE_CX}" cy="${SLIDE_CY}" type="screen16x9"/>
  <p:notesSz cx="${SLIDE_CY}" cy="9144000"/>
</p:presentation>`;

  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  ${slides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
    )
    .join('')}
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('')}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;

  entries.unshift(
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', data: Buffer.from(rootRels, 'utf8') },
    { name: 'ppt/presentation.xml', data: Buffer.from(presentationXml, 'utf8') },
    { name: 'ppt/_rels/presentation.xml.rels', data: Buffer.from(presentationRels, 'utf8') },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: Buffer.from(slideMasterXml, 'utf8') },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: Buffer.from(slideMasterRels, 'utf8') },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: Buffer.from(slideLayoutXml, 'utf8') },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: Buffer.from(slideLayoutRels, 'utf8') },
    { name: 'ppt/theme/theme1.xml', data: Buffer.from(themeXml(), 'utf8') },
  );

  return createZip(entries);
}
