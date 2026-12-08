// TacLog: Excel export of the saved scrims (the numbers coaches / analysts used to type by hand).
// Three sheets: one row per scrim, one row per round, and totals per map. Built in the browser; nothing is sent anywhere.
(function () {
  // ---- a small .xlsx writer (no outside library): sheets of plain rows, numbers kept as numbers, "0%" format for percent columns ----
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {   // [{name, data:Uint8Array}] -> Blob (stored, no compression)
    const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const nm = enc.encode(f.name), c = crc32(f.data), sz = f.data.length;
      const head = [0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0)];
      parts.push(new Uint8Array(head), nm, f.data);
      cen.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(sz), ...u32(sz), ...u16(nm.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += head.length + nm.length + sz;
    }
    const cl = cen.reduce((a, x) => a + x.length, 0);
    const end = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...cen, end], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const xe = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  function sheetXml(rows, pctCols) {
    const P = new Set(pctCols), w = rows[0].map((h, c) => Math.min(40, Math.max(8, ...rows.slice(0, 200).map((r) => { const v = r[c]; return v == null ? 0 : [...String(v)].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 2 : 1), 0); }), 0) + 2));
    const body = rows.map((r, ri) => "<row r=\"" + (ri + 1) + "\">" + r.map((v, ci) => {
      if (v == null || v === "") return "";
      const ref = colName(ci) + (ri + 1);
      if (typeof v === "number" && isFinite(v)) return "<c r=\"" + ref + "\"" + (ri && P.has(ci) ? " s=\"1\"" : "") + "><v>" + v + "</v></c>";
      return "<c r=\"" + ref + "\" t=\"inlineStr\"" + (ri ? "" : " s=\"2\"") + "><is><t xml:space=\"preserve\">" + xe(v) + "</t></is></c>";
    }).join("") + "</row>").join("");
    const last = colName(rows[0].length - 1) + rows.length;
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'
      + w.map((x, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + x + '" customWidth="1"/>').join("") + "</cols><sheetData>" + body + '</sheetData><autoFilter ref="A1:' + last + '"/></worksheet>';
  }
  function workbook(sheets) {   // [{name, rows, pct:[col indexes]}] -> Blob
    const enc = (s) => new TextEncoder().encode(s), n = sheets.length;
    const files = [
      { name: "[Content_Types].xml", data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("") + "</Types>") },
      { name: "_rels/.rels", data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>') },
      { name: "xl/workbook.xml", data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => '<sheet name="' + xe(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join("") + '</sheets><definedNames>' + sheets.map((s, i) => '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xe(s.name.slice(0, 31)) + "'!$A$1:$" + colName(s.rows[0].length - 1) + "$" + s.rows.length + "</definedName>").join("") + "</definedNames></workbook>") },
      { name: "xl/_rels/workbook.xml.rels", data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join("") + '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>') },
      { name: "xl/styles.xml", data: enc('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Yu Gothic"/></font><font><b/><sz val="11"/><name val="Yu Gothic"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF3CF"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>') },
      ...sheets.map((s, i) => ({ name: "xl/worksheets/sheet" + (i + 1) + ".xml", data: enc(sheetXml(s.rows, s.pct || [])) })),
    ];
    return zip(files);
  }
  function save(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  const MAPS = () => window.TACLOG_MAPS || [];
  const mapName = (id) => (MAPS().find((m) => m[0] === id) || [id, id || ""])[1];
  const ok = (r) => r && !r.void && (r.win === true || r.win === false);
  const cnt = (rs, f) => rs.filter(f).length;
  const pct = (a, b) => (b ? a / b : null);

  // the numbers of a set of rounds (one scrim, one map, or everything)
  function stats(rs) {
    const k = rs.filter(ok), atk = k.filter((r) => r.side === "attack"), def = k.filter((r) => r.side === "defense");
    const pis = k.filter((r) => r.n === 1 || r.n === 13);
    const fk = k.filter((r) => r.fk === "us" || r.fk === "them"), fkUs = fk.filter((r) => r.fk === "us");
    const atkPl = atk.filter((r) => r.planted === true), defPl = def.filter((r) => r.planted === true);
    const W = (a) => cnt(a, (r) => r.win === true);
    return {
      rounds: k.length, won: W(k), lost: k.length - W(k),
      atkW: W(atk), atkN: atk.length, defW: W(def), defN: def.length,
      pisW: W(pis), pisN: pis.length,
      fkUs: fkUs.length, fkN: fk.length, fkWin: W(fkUs), fdWin: W(fk.filter((r) => r.fk === "them")), fdN: fk.length - fkUs.length,
      atkPl: atkPl.length, postW: W(atkPl), defPl: defPl.length, retakeW: W(defPl),
    };
  }
  // columns shared by the scrim sheet and the totals sheet: [header, value(s), percent?]
  const COLS = [
    ["取得ラウンド", (s) => s.won], ["失ったラウンド", (s) => s.lost], ["ラウンド勝率", (s) => pct(s.won, s.rounds), 1],
    ["アタック取得", (s) => s.atkW], ["アタック数", (s) => s.atkN], ["アタック取得率", (s) => pct(s.atkW, s.atkN), 1],
    ["ディフェンス取得", (s) => s.defW], ["ディフェンス数", (s) => s.defN], ["ディフェンス取得率", (s) => pct(s.defW, s.defN), 1],
    ["ピストル取得", (s) => s.pisW], ["ピストル数", (s) => s.pisN],
    ["FB取得", (s) => s.fkUs], ["FB判定ラウンド", (s) => s.fkN], ["FB率", (s) => pct(s.fkUs, s.fkN), 1],
    ["FB取得時の勝率", (s) => pct(s.fkWin, s.fkUs), 1], ["FB献上時の勝率", (s) => pct(s.fdWin, s.fdN), 1],
    ["アタック設置数", (s) => s.atkPl], ["アタック設置率", (s) => pct(s.atkPl, s.atkN), 1], ["ポストプラント勝率", (s) => pct(s.postW, s.atkPl), 1],
    ["相手に設置された数", (s) => s.defPl], ["リテイク成功", (s) => s.retakeW], ["リテイク成功率", (s) => pct(s.retakeW, s.defPl), 1],
  ];

  async function download(matches, fileTag) {
    const ms = (matches || []).slice().sort((a, b) => String(a.date || a.created_at || "").localeCompare(String(b.date || b.created_at || "")));
    if (window.TLKit && TLKit.cleanFk) ms.forEach((m) => TLKit.cleanFk(m));
    const date = (m) => m.date || String(m.created_at || "").slice(0, 10);
    const comp = (m, s) => (((m.comps || {})[s]) || []).join(" / ");
    const head = ["日付", "相手", "マップ"], off = 3;

    // 1) one row per scrim
    const r1 = [head.concat(["結果", "スコア", "前半", ...COLS.map((c) => c[0]), "自チーム構成", "相手構成"])];
    ms.forEach((m) => {
      const rs = m.rounds || [], s = stats(rs), first = (rs.find((r) => r.n === 1) || {}).side;
      r1.push([date(m), m.opp || "", mapName(m.map), s.won > s.lost ? "勝" : s.lost > s.won ? "負" : "引", s.won + "-" + s.lost,
        first === "attack" ? "アタック" : first === "defense" ? "ディフェンス" : "", ...COLS.map((c) => c[1](s)), comp(m, "left"), comp(m, "right")]);
    });
    const pc1 = COLS.map((c, i) => (c[2] ? off + 3 + i : -1)).filter((i) => i >= 0);

    // 2) one row per round
    const r2 = [head.concat(["ラウンド", "サイド", "勝敗", "FB", "FBを取ったエージェント", "FBで倒されたエージェント", "設置", "サイト", "ピストル"])];
    ms.forEach((m) => (m.rounds || []).forEach((r) => {
      if (!r || r.void) return;
      r2.push([date(m), m.opp || "", mapName(m.map), r.n, r.side === "attack" ? "アタック" : r.side === "defense" ? "ディフェンス" : "",
        r.win === true ? "勝" : r.win === false ? "負" : "", r.fk === "us" ? "自チーム" : r.fk === "them" ? "相手" : "",
        r.fkBy || "", r.fkVictim || "", r.planted === true ? "あり" : r.planted === false ? "なし" : "", r.site || "", r.n === 1 || r.n === 13 ? "○" : ""]);
    }));

    // 3) totals per map (+ all)
    const r3 = [["マップ", "試合数", "勝", "負", ...COLS.map((c) => c[0])]];
    const byMap = {}; ms.forEach((m) => (byMap[m.map || ""] = byMap[m.map || ""] || []).push(m));
    const total = (name, list) => { const rs = list.flatMap((m) => m.rounds || []), s = stats(rs), res = list.map((m) => stats(m.rounds || []));
      r3.push([name, list.length, res.filter((x) => x.won > x.lost).length, res.filter((x) => x.lost > x.won).length, ...COLS.map((c) => c[1](s))]); };
    Object.keys(byMap).sort().forEach((k) => total(mapName(k) || "マップ不明", byMap[k]));
    total("合計", ms);
    const pc3 = COLS.map((c, i) => (c[2] ? 4 + i : -1)).filter((i) => i >= 0);

    const d = new Date(), tag = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
    const blob = workbook([{ name: "スクリム一覧", rows: r1, pct: pc1 }, { name: "ラウンド", rows: r2 }, { name: "マップ別の集計", rows: r3, pct: pc3 }]);
    (TLExport._save || save)(blob, "TacLog_" + (fileTag || "scrims") + "_" + tag + ".xlsx");
  }

  const TLExport = window.TLExport = { download, stats, workbook };
})();
