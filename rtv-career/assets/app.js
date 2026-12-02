/* -*- coding: utf-8 -*- */
/**
 * 广播电视学 · JD 匹配与职业导航 前端控制器
 */
(function (root) {
  "use strict";

  var DATA = root.RTVMatch.DATA;
  var ENGINE = root.RTVMatch.Engine;

  var STORAGE_KEY = "rtv_jd_match_store_v1";

  var defaultProfile = function () {
    return {
      name: "",
      school: "",
      major: "广播电视学",
      degree: "本科在读",
      gradYear: "2028",
      rankNote: "",
      phone: "",
      email: "",
      portfolio: "",
      city: "",
      startDate: "2027 年 1 月中旬",
      daysPerWeek: 4,
      months: 3,
      skills: [],
      honors: []
    };
  };

  var state = {
    activeTab: "tab-jd",
    profile: defaultProfile(),
    experiences: [],
    history: [],
    // Tab 1 状态
    currentJD: { company: "", role: "", jd: "" },
    analysis: null,
    orderIds: [],
    includedIds: {},
    showZeroModules: false,
    openerIndex: 0,
    customBrandHex: null,
    // Tab 2 状态
    mapCategory: "all",
    selectedRoleId: DATA.ROLES_CATALOG[0].id
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ---------------- 持久化 ----------------

  function loadState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var obj = JSON.parse(raw);
        if (obj.profile) state.profile = Object.assign(defaultProfile(), obj.profile);
        if (Array.isArray(obj.experiences)) state.experiences = obj.experiences;
        if (Array.isArray(obj.history)) state.history = obj.history.slice(0, 20);
      }
    } catch (e) {
      // 忽略异常本地数据
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        profile: state.profile,
        experiences: state.experiences,
        history: state.history.slice(0, 20)
      }));
    } catch (e) {
      // ignore quota error
    }
    updateHeaderCount();
  }

  function updateHeaderCount() {
    var cnt = state.experiences.length;
    $("nav-exp-count").textContent = String(cnt);
    $("exp-list-count").textContent = String(cnt);
    $("jd-empty-guide").classList.toggle("hidden", cnt > 0);
  }

  // ---------------- 导航切换 ----------------

  function switchTab(tabId) {
    state.activeTab = tabId;
    var panels = document.querySelectorAll(".tab-panel");
    for (var i = 0; i < panels.length; i++) {
      panels[i].classList.toggle("active", panels[i].id === tabId);
    }
    var btns = document.querySelectorAll(".nav-btn");
    for (var j = 0; j < btns.length; j++) {
      btns[j].classList.toggle("active", btns[j].getAttribute("data-tab") === tabId);
    }
    if (tabId === "tab-map") {
      renderRoleMap();
    } else if (tabId === "tab-rec") {
      renderRecommendations();
    } else if (tabId === "tab-exp") {
      renderProfileForm();
      renderExperienceList();
    }
  }

  // ---------------- TAB 1: JD 匹配评分 ----------------

  function initSampleJDSelect() {
    var sel = $("jd-sample-select");
    if (!sel) return;
    DATA.ROLES_CATALOG.forEach(function (r) {
      var opt = document.createElement("option");
      opt.value = r.id;
      opt.textContent = "试测：" + r.name;
      sel.appendChild(opt);
    });
  }

  function fillSampleJD(roleId) {
    if (!roleId) return;
    var found = DATA.ROLES_CATALOG.filter(function (r) { return r.id === roleId; })[0];
    if (!found) return;
    $("jd-company").value = (found.typicalCompanies && found.typicalCompanies[0]) ? found.typicalCompanies[0].split("/")[0] : "示例公司";
    $("jd-role").value = found.name;
    $("jd-text").value = found.sampleJD;
    $("jd-sample-select").value = "";
    runAnalyze();
  }

  function clearJDForm() {
    $("jd-company").value = "";
    $("jd-role").value = "";
    $("jd-text").value = "";
    $("jd-err").classList.add("hidden");
    $("jd-analysis-wrap").classList.add("hidden");
    $("greet-result").classList.add("hidden");
  }

  function showJDError(msg) {
    var el = $("jd-err");
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function runAnalyze() {
    $("jd-err").classList.add("hidden");
    var company = $("jd-company").value.trim();
    var role = $("jd-role").value.trim();
    var jd = $("jd-text").value.trim();
    if (jd.length < 30) {
      showJDError("JD 原文太短了，至少粘贴 30 个字再进行分析。");
      return;
    }

    state.currentJD = { company: company, role: role, jd: jd };
    state.customBrandHex = null;

    var res = ENGINE.analyzeJD({
      company: company,
      role: role,
      jd: jd,
      experiences: state.experiences,
      profile: state.profile
    });

    state.analysis = res;
    state.orderIds = res.order.map(function (o) { return o.id; });
    state.includedIds = {};
    res.order.forEach(function (o, idx) {
      // 默认勾选得分>0的模块（如果全都0分，则前4条默认勾选）
      state.includedIds[o.id] = o.score > 0 || idx < 4;
    });
    state.showZeroModules = false;

    renderJDAnalysis(res);
    $("jd-analysis-wrap").classList.remove("hidden");
    $("greet-result").classList.add("hidden");

    if (!res.noExperiences) {
      var now = new Date();
      var ts = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-"
        + String(now.getDate()).padStart(2, "0") + " "
        + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
      state.history.unshift({
        ts: ts,
        company: res.company,
        role: res.role,
        score: res.score,
        verdict: res.verdict,
        jd: jd
      });
      state.history = state.history.slice(0, 20);
      saveState();
      renderHistory();
    }
  }

  function renderJDAnalysis(r) {
    var warn = $("jd-quality-warn");
    if (r.jdQuality && !r.jdQuality.complete) {
      warn.textContent = "⚠ " + r.jdQuality.notice;
      warn.classList.remove("hidden");
    } else {
      warn.classList.add("hidden");
    }

    var scoreEl = $("jd-score");
    var barEl = $("jd-bar");
    scoreEl.innerHTML = r.noExperiences
      ? '—<small>/100</small>'
      : (esc(r.score) + '<small>/100</small>');
    barEl.style.width = (r.noExperiences ? 0 : r.score) + "%";
    var scoreCls = r.noExperiences ? "" : (r.score >= 75 ? "score-high" : (r.score >= 50 ? "score-mid" : "score-low"));
    scoreEl.className = "score" + (scoreCls ? " " + scoreCls : "");
    barEl.className = scoreCls;

    var gateEl = $("jd-gate");
    gateEl.textContent = "门槛：" + r.gate.label;
    gateEl.className = "gate " + (r.gate.blocked ? "no" : "ok");

    $("jd-conclusion").textContent = r.conclusion;

    // 利好
    var posBlock = $("jd-pos-block");
    posBlock.classList.toggle("hidden", !r.positives.length);
    $("jd-pos").innerHTML = r.positives.map(function (p) {
      return '<span class="tag pos">✓ ' + esc(p.tag) + (p.why ? ' · ' + esc(p.why) : '') + '</span>';
    }).join("");

    // 命中词
    $("jd-hits").innerHTML = r.noExperiences
      ? '<span class="hint">填写经历后将展示命中的能力标签</span>'
      : (r.hits.length
        ? r.hits.map(function (h) { return '<span class="tag hit">' + esc(h.tag) + '</span>'; }).join("")
        : '<span class="hint">暂未命中明显关键词，可对照下方缺口补强或换同义表达</span>');

    // 缺口与建议
    var missBlock = $("jd-miss-block");
    missBlock.classList.toggle("hidden", !r.misses.length);
    $("jd-misses").innerHTML = r.misses.map(function (m) {
      return '<span class="tag miss">' + esc(m.keyword) + '</span>';
    }).join("");
    $("jd-miss-tips").innerHTML = r.misses.slice(0, 5).map(function (m) {
      return '<div class="miss-tip-item"><b>' + esc(m.keyword) + '：</b>' + esc(m.tip) + '</div>';
    }).join("");

    // 风险
    var riskBlock = $("jd-risk-block");
    riskBlock.classList.toggle("hidden", !r.risks.length);
    $("jd-risks").innerHTML = r.risks.map(function (rk) {
      return '<div class="risk ' + (rk.level === "soft" ? "soft" : "") + '">⚠ ' + esc(rk.text) + '</div>';
    }).join("");

    // 模块排序列表 & 导出区
    $("jd-modules-card").classList.toggle("hidden", r.noExperiences);
    $("jd-export-card").classList.toggle("hidden", r.noExperiences);
    if (!r.noExperiences) {
      renderJDModules();
      fillGreetingStyleSelect(ENGINE.detectGreetingStyle(state.currentJD.jd, state.currentJD.role));
    }
  }

  function renderJDModules() {
    var byId = {};
    state.analysis.order.forEach(function (o) { byId[o.id] = o; });
    var hitIds = state.orderIds.filter(function (id) { return byId[id] && byId[id].score > 0; });
    var zeroIds = state.orderIds.filter(function (id) { return byId[id] && byId[id].score === 0; });
    var shown = state.showZeroModules ? hitIds.concat(zeroIds) : hitIds.slice(0, 8);
    if (!shown.length) shown = state.orderIds.slice(0, 8);

    var hiddenCount = (hitIds.length - Math.min(hitIds.length, 8)) + zeroIds.length;

    var html = shown.map(function (id) {
      var o = byId[id];
      var i = state.orderIds.indexOf(id);
      var checked = state.includedIds[id] ? "checked" : "";
      var boostsHtml = (o.boosts || []).map(function (b) {
        return '<i>+' + esc(b.points) + ' ' + esc(b.name) + '</i>';
      }).join("");
      var whyHtml = (o.hits && o.hits.length)
        ? '<div class="why"><em>命中：</em>' + o.hits.slice(0, 8).map(esc).join("、") + boostsHtml + '</div>'
        : (boostsHtml ? '<div class="why">' + boostsHtml + '</div>' : "");

      return '<div class="item' + (o.score > 0 ? '' : ' zero') + '">'
        + '<div class="item-check"><input type="checkbox" ' + checked + ' onchange="RTVApp.toggleIncludeExp(\'' + esc(id) + '\', this.checked)" title="是否放入导出简历"></div>'
        + '<div class="rank">' + (i + 1) + '</div>'
        + '<div class="t"><b>' + esc(o.title) + '</b><span>' + esc(o.role) + '</span>' + whyHtml + '</div>'
        + '<div class="s">' + esc(o.score) + ' 分</div>'
        + '<div class="mv">'
        + '<button onclick="RTVApp.moveExpOrder(' + i + ',-1)" title="上移">↑</button>'
        + '<button onclick="RTVApp.moveExpOrder(' + i + ',1)" title="下移">↓</button>'
        + '</div></div>';
    }).join("");

    if (!state.showZeroModules && hiddenCount > 0) {
      html += '<div class="fold" onclick="RTVApp.toggleZeroModules()">展开其余 ' + hiddenCount + ' 条低匹配/未命中经历 ▾</div>';
    } else if (state.showZeroModules && zeroIds.length > 0) {
      html += '<div class="fold" onclick="RTVApp.toggleZeroModules()">收起未命中经历 ▴</div>';
    }
    $("jd-modlist").innerHTML = html;
  }

  function toggleIncludeExp(id, checked) {
    state.includedIds[id] = checked;
  }

  function toggleZeroModules() {
    state.showZeroModules = !state.showZeroModules;
    renderJDModules();
  }

  function moveExpOrder(idx, dir) {
    var j = idx + dir;
    if (j < 0 || j >= state.orderIds.length) return;
    var tmp = state.orderIds[idx];
    state.orderIds[idx] = state.orderIds[j];
    state.orderIds[j] = tmp;
    renderJDModules();
  }

  // ---------------- 打招呼话术 ----------------

  function fillGreetingStyleSelect(detectedId) {
    var sel = $("greet-style-select");
    if (sel.options.length <= 1) {
      Object.keys(DATA.GREETING_STYLES).forEach(function (id) {
        var opt = document.createElement("option");
        opt.value = id;
        opt.textContent = DATA.GREETING_STYLES[id].label;
        sel.appendChild(opt);
      });
    }
    if (!sel.value && detectedId) sel.value = detectedId;
  }

  function generateGreeting() {
    if (!state.experiences.length) return;
    var selVal = $("greet-style-select").value || null;
    var openerMode = $("greet-mode-select") ? $("greet-mode-select").value : "keywords";
    var res = ENGINE.composeGreeting({
      profile: state.profile,
      experiences: state.experiences,
      scoredOrder: state.analysis ? state.analysis.order : [],
      styleId: selVal,
      openerMode: openerMode,
      openerIndex: state.openerIndex,
      company: state.currentJD.company,
      role: state.currentJD.role,
      jd: state.currentJD.jd
    });
    $("greet-style-select").value = res.styleId;
    var modeLabel = res.openerMode === "keywords" ? ("前10字优势「" + res.leadPreview + "」") : "标准身份开头";
    $("greet-meta").textContent = "已识别岗型：" + res.label + " · " + modeLabel + " · 引用经历：" + (res.usedExperiences.join(" + ") || "基础档案");
    $("greet-text").value = res.text;

    var over = res.length > res.maxLen;
    var cntEl = $("greet-count");
    cntEl.textContent = res.length + " 字" + (over ? "（超出 " + res.maxLen + " 字建议适当删减一句）" : " / 建议上限 " + res.maxLen + " 字");
    cntEl.style.color = over ? "var(--red)" : "var(--muted)";

    $("greet-avoid").innerHTML = (res.avoid || []).map(function (a) {
      return '<div class="miss-tip-item"><b>避坑提示：</b>' + esc(a) + '</div>';
    }).join("");
    $("greet-result").classList.remove("hidden");
  }

  function switchGreetingOpener() {
    state.openerIndex += 1;
    generateGreeting();
  }

  function copyGreeting() {
    var box = $("greet-text");
    box.select();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(box.value).then(function () {
        $("greet-count").textContent = "已复制到剪贴板！（" + box.value.length + " 字）";
      }).catch(function () {
        document.execCommand("copy");
      });
    } else {
      document.execCommand("copy");
    }
  }

  // ---------------- 定制 A4 简历预览、打印与下载 ----------------

  function buildResumeHtmlFragment() {
    var p = state.profile;
    var brand = ENGINE.resolveBrandColor(state.currentJD.company, state.customBrandHex);
    var bulletMode = ($("resume-bullet-mode") && $("resume-bullet-mode").value) || "auto";

    var byId = {};
    state.experiences.forEach(function (e) { byId[e.id] = e; });
    var chosenExps = state.orderIds
      .filter(function (id) { return state.includedIds[id] && byId[id]; })
      .map(function (id) { return byId[id]; })
      .slice(0, 8);

    if (!chosenExps.length) chosenExps = state.experiences.slice(0, 6);

    var contacts = [];
    if (p.phone) contacts.push(p.phone);
    if (p.email) contacts.push(p.email);
    if (p.portfolio) contacts.push(p.portfolio);
    if (p.city) contacts.push(p.city);

    var roleText = state.currentJD.role || "实习生";
    var tagline = roleText + " · " + (p.gradYear || "2028") + " 届" + (p.degree || "本科")
      + (p.startDate ? (" · " + p.startDate + "起可实习（每周" + (p.daysPerWeek || 4) + "天）") : "");

    var scoreMap = {};
    if (state.analysis && state.analysis.order) {
      state.analysis.order.forEach(function (o) { scoreMap[o.id] = o; });
    }

    var expHtml = chosenExps.map(function (exp, idx) {
      var useLong = bulletMode === "long" || (bulletMode === "auto" && idx < 3);
      var bullets = (useLong ? exp.bullets_long : exp.bullets_short);
      if (!bullets || !bullets.length) bullets = exp.bullets_long || exp.bullets_short || [];
      var hitInfo = scoreMap[exp.id];
      var tagsToShow = (hitInfo && hitInfo.hits && hitInfo.hits.length)
        ? hitInfo.hits.slice(0, 4)
        : (exp.tags || []).slice(0, 4);

      return '<div class="r-item">'
        + '<div class="r-row">'
        + '<div><span class="r-org">' + esc(exp.title) + '</span><span class="r-role">' + esc(exp.role) + '</span></div>'
        + '<div class="r-meta">' + esc(exp.time) + '</div>'
        + '</div>'
        + '<ul>' + bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join("") + '</ul>'
        + (tagsToShow.length
          ? '<div class="r-tags">' + tagsToShow.map(function (t) { return '<span class="r-tag">' + esc(t) + '</span>'; }).join("") + '</div>'
          : '')
        + '</div>';
    }).join("");

    var skillsHtml = (p.skills && p.skills.length)
      ? '<section><h3 class="r-h2">专业技能</h3>'
        + p.skills.map(function (sk) {
          return '<div class="r-kv"><b>' + esc(sk.label) + '：</b>' + esc(sk.text) + '</div>';
        }).join("")
        + '</section>'
      : "";

    var honorsHtml = (p.honors && p.honors.length)
      ? '<section><h3 class="r-h2">荣誉与校园组织</h3><ul>'
        + p.honors.map(function (h) { return '<li>' + esc(h) + '</li>'; }).join("")
        + '</ul></section>'
      : "";

    var styleVars = "--r-brand:" + brand.brand + ";--r-soft:" + brand.soft + ";--r-text:" + brand.text + ";";
    var sheet = '<div class="resume-paper" style="' + styleVars + '">'
      + '<header>'
      + '<div class="r-namebar"></div>'
      + '<div class="r-name">' + esc(p.name || "求职者姓名") + '</div>'
      + '<div class="r-tagline">' + esc(tagline) + '</div>'
      + (contacts.length ? '<div class="r-contact">' + contacts.map(function (c) { return '<span>' + esc(c) + '</span>'; }).join("") + '</div>' : '')
      + '</header>'
      + '<section><h3 class="r-h2">教育背景</h3>'
      + '<div class="r-row"><div><span class="r-org">' + esc(p.school || "就读院校") + '</span><span class="r-role">' + esc(p.major || "广播电视学") + ' · ' + esc(p.degree || "本科在读") + '</span></div>'
      + '<div class="r-meta">' + esc((p.gradYear || "2028") + " 届") + '</div></div>'
      + (p.rankNote ? '<ul><li>' + esc(p.rankNote) + '</li></ul>' : '')
      + '</section>'
      + '<section><h3 class="r-h2">相关经历与作品实践</h3>' + expHtml + '</section>'
      + skillsHtml
      + honorsHtml
      + '</div>';

    return { sheet: sheet, brand: brand };
  }

  function openResumePreview() {
    if (!state.experiences.length) {
      showJDError("请先填写或导入至少一条个人经历再生成简历。");
      return;
    }
    refreshResumePreview();
    $("modal-resume").classList.remove("hidden");
  }

  function refreshResumePreview() {
    var built = buildResumeHtmlFragment();
    $("resume-preview-container").innerHTML = built.sheet;
    $("print-resume-root").innerHTML = built.sheet;
    $("resume-brand-origin").textContent = built.brand.origin;
    $("resume-color-picker").value = built.brand.brand;
  }

  function updateResumePreviewColor(hex) {
    state.customBrandHex = hex;
    refreshResumePreview();
  }

  function printResume() {
    refreshResumePreview();
    window.print();
  }

  function downloadResumeHtml() {
    var built = buildResumeHtmlFragment();
    var title = (state.currentJD.company || "定制") + "_" + (state.currentJD.role || "简历");
    var fullHtml = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(title) + '</title>'
      + '<style>'
      + '@page{size:A4;margin:10mm 12mm}*{box-sizing:border-box}body{margin:0;padding:18px;background:#f4f3ef;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1c1c1c}'
      + '.resume-paper{width:186mm;max-width:100%;margin:0 auto;background:#fff;padding:11mm 13mm;font-size:9.2pt;line-height:1.46;box-shadow:0 4px 18px rgba(0,0,0,.08);print-color-adjust:exact;-webkit-print-color-adjust:exact}'
      + '.resume-paper header{position:relative;padding-left:9pt;padding-bottom:5pt;margin-bottom:8pt;border-bottom:1.4pt solid var(--r-brand)}'
      + '.r-namebar{position:absolute;left:0;top:1pt;bottom:5pt;width:3pt;background:var(--r-brand)}'
      + '.r-name{font-size:19pt;font-weight:700;letter-spacing:1.5pt;line-height:1.1}'
      + '.r-tagline{font-size:9.2pt;color:#333;margin-top:3pt}'
      + '.r-contact{font-size:8.4pt;color:#444;margin-top:4pt;display:flex;flex-wrap:wrap;gap:10pt}'
      + '.resume-paper section{margin-bottom:7pt}'
      + 'h3.r-h2{font-size:10.2pt;font-weight:700;margin:0 0 4pt;padding-left:6pt;border-left:3pt solid var(--r-brand);border-bottom:0.6pt solid #ddd;padding-bottom:2pt}'
      + '.r-item{margin-bottom:5pt}.r-row{display:flex;justify-content:space-between;align-items:baseline;gap:8pt}'
      + '.r-org{font-weight:700;font-size:9.2pt}.r-role{color:#555;font-size:8.6pt;margin-left:6pt}.r-meta{font-size:8.3pt;color:#666;white-space:nowrap}'
      + 'ul{margin:2pt 0 0;padding-left:13pt}li{margin-bottom:1.5pt;font-size:8.8pt}'
      + '.r-tags{margin-top:2pt;display:flex;flex-wrap:wrap;gap:3pt}'
      + '.r-tag{font-size:7.5pt;padding:0.5pt 5pt;border-radius:3pt;background:var(--r-soft);color:var(--r-text)}'
      + '.r-kv{font-size:8.8pt;margin-bottom:2pt}'
      + '@media print{body{background:#fff;padding:0}.resume-paper{width:100%;box-shadow:none;padding:0}}'
      + '</style></head><body>' + built.sheet + '</body></html>';

    var blob = new Blob([fullHtml], { type: "text/html;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = title.replace(/[\\/:*?"<>|]/g, "_") + ".html";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ---------------- 历史记录 ----------------

  function renderHistory() {
    var box = $("jd-history");
    if (!state.history.length) {
      box.innerHTML = '<span class="hint">还没有分析记录。</span>';
      return;
    }
    box.innerHTML = '<table><thead><tr><th>时间</th><th>公司</th><th>岗位</th><th>能力匹配</th><th>操作</th></tr></thead><tbody>'
      + state.history.map(function (it, idx) {
        return '<tr><td>' + esc(it.ts) + '</td><td>' + esc(it.company) + '</td><td>' + esc(it.role) + '</td>'
          + '<td><b>' + esc(it.score) + '</b>（' + esc(it.verdict) + '）</td>'
          + '<td><button class="btn sm ghost" onclick="RTVApp.replayHistory(' + idx + ')">重新载入</button></td></tr>';
      }).join("")
      + '</tbody></table>';
  }

  function replayHistory(idx) {
    var it = state.history[idx];
    if (!it) return;
    $("jd-company").value = it.company;
    $("jd-role").value = it.role;
    $("jd-text").value = it.jd;
    runAnalyze();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function clearHistory() {
    if (!confirm("确认清空最近分析历史？不会影响你的个人经历库。")) return;
    state.history = [];
    saveState();
    renderHistory();
  }

  // ---------------- TAB 2: 岗位能力地图 ----------------

  function renderRoleMap() {
    var hasExp = state.experiences.length > 0;
    var banner = $("map-status-banner");
    if (hasExp) {
      banner.innerHTML = '<div><strong>已关联你的 ' + state.experiences.length + ' 条经历：</strong>右侧按深浅度自动区分 <span class="tag pos">✓ 支撑扎实</span> <span class="tag partial">◐ 初步具备</span> <span class="tag miss">待补充</span>，方便针对性攒简历。</div>'
        + '<button class="btn sm ghost" onclick="RTVApp.switchTab(\'tab-rec\')">查看完整岗位推荐排序 →</button>';
    } else {
      banner.innerHTML = '<div><strong>当前处于免填经历浏览模式：</strong>你可以直接查看广播电视学 16 个常见目标岗位的真实能力要求与积累路径；填写经历后将自动叠加匹配度对照。</div>'
        + '<button class="btn sm" onclick="RTVApp.loadSampleAndRefreshMap()">一键载入广电示例看看对照效果</button>';
    }

    $("map-category-chips").innerHTML = DATA.ROLE_CATEGORIES.map(function (cat) {
      var active = state.mapCategory === cat.id ? "active" : "";
      return '<button class="chip cat-' + esc(cat.id) + ' ' + active + '" onclick="RTVApp.selectMapCategory(\'' + esc(cat.id) + '\')">' + esc(cat.name) + '</button>';
    }).join("");

    renderRoleMapList();
    renderRoleMapDetail();
  }

  function selectMapCategory(catId) {
    state.mapCategory = catId;
    renderRoleMap();
  }

  function renderRoleMapList() {
    var q = ($("map-search").value || "").trim().toLowerCase();
    var hasExp = state.experiences.length > 0;
    var filtered = DATA.ROLES_CATALOG.filter(function (r) {
      if (state.mapCategory !== "all" && r.categoryId !== state.mapCategory) return false;
      if (!q) return true;
      var hay = [r.name, r.category, r.summary]
        .concat(r.typicalCompanies || [])
        .concat((r.competencies || []).map(function (c) { return c.name + " " + (c.keywords || []).join(" "); }))
        .join(" ").toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    if (!filtered.length) {
      $("map-role-list").innerHTML = '<div class="hint" style="padding:12px">没有搜到匹配的岗位，试试换个关键词。</div>';
      return;
    }

    // 如果当前选中的岗位不在过滤结果里，选中第一条
    if (!filtered.some(function (r) { return r.id === state.selectedRoleId; })) {
      state.selectedRoleId = filtered[0].id;
    }

    $("map-role-list").innerHTML = filtered.map(function (r) {
      var active = r.id === state.selectedRoleId ? "active" : "";
      var badge = "";
      if (hasExp) {
        var ev = ENGINE.evaluateRoleReadiness(r, state.experiences);
        var cls = ev.readiness >= 70 ? "" : (ev.readiness >= 45 ? "mid" : "low");
        badge = '<span class="mini-score ' + cls + '">' + ev.readiness + '%</span>';
      }
      return '<button class="role-nav-item cat-' + esc(r.categoryId) + ' ' + active + '" onclick="RTVApp.selectMapRole(\'' + esc(r.id) + '\')">'
        + '<div class="role-nav-title"><span>' + esc(r.name) + '</span>' + badge + '</div>'
        + '<div class="role-nav-cat"><i class="cat-dot"></i>' + esc(r.category) + '</div>'
        + '</button>';
    }).join("");
  }

  function selectMapRole(roleId) {
    state.selectedRoleId = roleId;
    renderRoleMapList();
    renderRoleMapDetail();
  }

  function renderRoleMapDetail() {
    var roleObj = DATA.ROLES_CATALOG.filter(function (r) { return r.id === state.selectedRoleId; })[0]
      || DATA.ROLES_CATALOG[0];
    var ev = ENGINE.evaluateRoleReadiness(roleObj, state.experiences);

    var headScore = ev.hasExperiences
      ? '<div class="readiness-badge ' + (ev.readiness >= 70 ? 'pos' : (ev.readiness >= 45 ? 'partial' : 'miss')) + '">'
        + '<span class="readiness-label">当前能力准备度</span>'
        + '<span class="readiness-num">' + ev.readiness + '<small>%</small></span>'
        + '</div>'
      : '<span class="tag plus">通用能力标准</span>';

    var compsHtml = ev.competencies.map(function (c) {
      var cardCls = "comp-card";
      var statusBadge = '<span class="tag ' + (c.level === "core" ? "core" : "plus") + '">' + (c.level === "core" ? "核心必备" : "加分项") + '</span>';
      var evidenceHtml = "";

      if (ev.hasExperiences) {
        if (c.status === "strong") {
          cardCls += " covered";
          statusBadge += ' <span class="tag pos">✓ 支撑扎实 · ' + c.strength + '%</span>';
        } else if (c.status === "partial") {
          cardCls += " partial";
          statusBadge += ' <span class="tag partial">◐ 初步具备 · ' + c.strength + '%（可补强）</span>';
        } else {
          cardCls += " missing";
          statusBadge += ' <span class="tag miss">待补充' + (c.strength ? (' · ' + c.strength + '%') : '') + '</span>';
        }
        if (c.matchedModules.length) {
          evidenceHtml = '<div class="why" style="margin-top:6px"><em>对应你的经历：</em>'
            + c.matchedModules.map(function (m) {
              return '<b>' + esc(m.title) + '</b>（命中：' + m.hits.slice(0, 4).map(esc).join("、") + '）';
            }).join("；") + '</div>';
        }
      }

      return '<div class="' + cardCls + '">'
        + '<div class="comp-head"><span class="comp-title">' + esc(c.name) + '</span><div>' + statusBadge + '</div></div>'
        + '<div class="comp-desc">' + esc(c.desc) + '</div>'
        + '<div class="tags">' + (c.keywords || []).slice(0, 7).map(function (k) {
          return '<span class="tag ' + (c.matchedWords.indexOf(k) !== -1 ? 'hit' : 'miss') + '">' + esc(k) + '</span>';
        }).join("") + '</div>'
        + evidenceHtml
        + '<div class="comp-build"><strong>如何积累这项经历：</strong>' + esc(c.howToBuild) + '</div>'
        + '</div>';
    }).join("");

    var guide = roleObj.accumulationGuide || {};
    var pitfallsHtml = (roleObj.pitfalls || []).map(function (pf) {
      return '<div class="risk soft">⚠ ' + esc(pf) + '</div>';
    }).join("");

    $("map-role-detail").innerHTML =
      '<div class="card-head detail-head">'
      + '<div><div style="margin-bottom:6px"><span class="cat-pill cat-' + esc(roleObj.categoryId) + '">' + esc(roleObj.category) + '</span></div>'
      + '<h2 style="margin:0;font-size:26px">' + esc(roleObj.name) + '</h2>'
      + '<div class="hint" style="margin-top:5px">典型雇主：' + (roleObj.typicalCompanies || []).map(esc).join(" / ") + '</div></div>'
      + '<div class="detail-head-actions">' + headScore
      + '<button class="btn sm" onclick="RTVApp.testRoleSampleJD(\'' + esc(roleObj.id) + '\')">用该岗位典型 JD 试测 →</button>'
      + '</div></div>'
      + '<p style="margin:6px 0 18px">' + esc(roleObj.summary) + '</p>'
      + '<div class="block" style="margin-top:0"><h3 class="detail-section-title">岗位能力要求与积累指引</h3>' + compsHtml + '</div>'
      + '<div class="block"><h3 class="detail-section-title">三阶段落地建议</h3>'
      + '<div class="stage-grid">'
      + '<div class="stage-box stage-1"><h4>01. 校内起步</h4>' + esc(guide.campus) + '</div>'
      + '<div class="stage-box stage-2"><h4>02. 作品集沉淀</h4>' + esc(guide.portfolio) + '</div>'
      + '<div class="stage-box stage-3"><h4>03. 简历量化表达</h4>' + esc(guide.resume) + '</div>'
      + '</div></div>'
      + '<div class="block"><h3 class="detail-section-title">常见避坑提醒</h3>' + pitfallsHtml + '</div>';
  }

  function testRoleSampleJD(roleId) {
    switchTab("tab-jd");
    fillSampleJD(roleId);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------------- TAB 3: 根据已有经历推荐岗位 ----------------

  function renderRecommendations() {
    var emptyEl = $("rec-empty-state");
    var contentEl = $("rec-content");
    if (!state.experiences.length) {
      emptyEl.classList.remove("hidden");
      contentEl.classList.add("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    contentEl.classList.remove("hidden");

    var recs = ENGINE.recommendRoles(state.experiences, DATA.ROLES_CATALOG);
    var top1 = recs[0];
    $("rec-summary-banner").innerHTML = '<div>已基于你的 <strong>' + state.experiences.length + ' 条经历</strong> 评估全库 16 个岗位：你当前最契合的方向是 <strong>'
      + esc(top1.role.name) + '（' + esc(top1.score) + ' 分）</strong>。</div>'
      + '<button class="btn sm ghost" onclick="RTVApp.switchTab(\'tab-exp\')">补充更多经历刷新推荐</button>';

    var top3Html = recs.slice(0, 3).map(function (item, idx) {
      var tierCls = item.score >= 72 ? "tier-high" : (item.score >= 50 ? "tier-mid" : "tier-low");
      var expBadges = item.topExperiences.length
        ? item.topExperiences.map(function (e) {
          return '<div style="font-size:12.5px;margin-bottom:3px">• <b>' + esc(e.title) + '</b> <span class="hint">(' + e.hits.slice(0, 3).map(esc).join("、") + ')</span></div>';
        }).join("")
        : '<div class="hint">暂无强匹配经历</div>';

      var gapHtml = item.priorityGaps.length
        ? '<div class="rec-gap-box"><strong>' + (item.priorityGaps[0].status === "partial" ? "可进一步补强：" : "最值得补齐的短板：") + '</strong>' + esc(item.priorityGaps[0].name) + '<br><span class="hint">' + esc(item.priorityGaps[0].howToBuild) + '</span></div>'
        : '<div class="rec-gap-box ready"><strong>核心能力均已扎实覆盖：</strong>建议直接用真实 JD 测分并投递！</div>';

      var podiumBadge = idx === 0 ? '<span class="podium-badge">★ 首选主投</span>' : '';
      var primaryCta = idx === 0 ? ' primary-cta' : '';
      return '<div class="rec-card rank-' + (idx + 1) + (idx === 0 ? ' top1' : '') + '">'
        + '<div>'
        + '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">'
        + '<div><span class="hint cat-' + esc(item.role.categoryId) + '" style="letter-spacing:0.12em"><i class="cat-dot"></i>NO. 0' + (idx + 1) + ' · ' + esc(item.role.category) + '</span>' + podiumBadge + '<h3 style="margin:5px 0 8px;font-family:var(--font-serif);font-weight:400;font-size:20px">' + esc(item.role.name) + '</h3></div>'
        + '<div style="text-align:right"><div class="rec-score">' + esc(item.score) + '</div><span class="rec-tier ' + tierCls + '">' + esc(item.tier) + '</span></div>'
        + '</div>'
        + '<div style="margin:8px 0">' + expBadges + '</div>'
        + gapHtml
        + '</div>'
        + '<div class="row" style="margin-top:4px">'
        + '<button class="btn sm' + primaryCta + '" onclick="RTVApp.jumpToMapRole(\'' + esc(item.role.id) + '\')">查看能力地图</button>'
        + '<button class="btn sm ghost" onclick="RTVApp.testRoleSampleJD(\'' + esc(item.role.id) + '\')">测一测典型 JD</button>'
        + '</div></div>';
    }).join("");

    $("rec-top3").innerHTML = top3Html;

    $("rec-all-table").innerHTML = '<table><thead><tr><th>排名</th><th>岗位方向</th><th>类别</th><th>推荐分</th><th>能力覆盖</th><th>层级建议</th><th>最支撑经历</th><th>操作</th></tr></thead><tbody>'
      + recs.map(function (item, idx) {
        var tierCls = item.score >= 72 ? "tier-high" : (item.score >= 50 ? "tier-mid" : "tier-low");
        var scCls = item.score >= 72 ? "score-text-high" : (item.score >= 50 ? "score-text-mid" : "score-text-low");
        var topExpName = item.topExperiences[0] ? item.topExperiences[0].title : "—";
        return '<tr><td>#' + (idx + 1) + '</td><td><b>' + esc(item.role.name) + '</b></td>'
          + '<td class="hint cat-' + esc(item.role.categoryId) + '"><i class="cat-dot"></i>' + esc(item.role.category) + '</td>'
          + '<td class="' + scCls + '">' + esc(item.score) + '</td>'
          + '<td>' + esc(item.readiness) + '%</td>'
          + '<td><span class="rec-tier ' + tierCls + '">' + esc(item.tier) + '</span></td>'
          + '<td>' + esc(topExpName) + '</td>'
          + '<td><button class="btn sm ghost" onclick="RTVApp.jumpToMapRole(\'' + esc(item.role.id) + '\')">详情</button></td></tr>';
      }).join("")
      + '</tbody></table>';
  }

  function jumpToMapRole(roleId) {
    state.mapCategory = "all";
    state.selectedRoleId = roleId;
    switchTab("tab-map");
  }

  // ---------------- TAB 4: 个人档案与经历管理 ----------------

  function renderProfileForm() {
    var p = state.profile;
    $("prof-name").value = p.name || "";
    $("prof-school").value = p.school || "";
    $("prof-major").value = p.major || "广播电视学";
    $("prof-degree").value = p.degree || "本科在读";
    $("prof-grad").value = p.gradYear || "2028";
    $("prof-start").value = p.startDate || "";
    $("prof-days").value = p.daysPerWeek || 4;
    $("prof-months").value = p.months || 3;
    $("prof-phone").value = p.phone || "";
    $("prof-email").value = p.email || "";
    $("prof-city").value = p.city || "";
    $("prof-rank").value = p.rankNote || "";
    $("prof-portfolio").value = p.portfolio || "";
    $("prof-skills").value = (p.skills || []).map(function (s) { return s.label + "：" + s.text; }).join("\n");
    $("prof-honors").value = (p.honors || []).join("\n");
  }

  function saveProfileFromForm() {
    var skillsRaw = $("prof-skills").value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var skills = skillsRaw.map(function (line) {
      var idx = line.indexOf("：");
      if (idx === -1) idx = line.indexOf(":");
      if (idx !== -1) {
        return { label: line.slice(0, idx).trim(), text: line.slice(idx + 1).trim() };
      }
      return { label: "技能", text: line };
    });
    var honors = $("prof-honors").value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);

    state.profile = {
      name: $("prof-name").value.trim(),
      school: $("prof-school").value.trim(),
      major: $("prof-major").value.trim() || "广播电视学",
      degree: $("prof-degree").value,
      gradYear: $("prof-grad").value.trim() || "2028",
      startDate: $("prof-start").value.trim(),
      daysPerWeek: Number($("prof-days").value || 4),
      months: Number($("prof-months").value || 3),
      phone: $("prof-phone").value.trim(),
      email: $("prof-email").value.trim(),
      city: $("prof-city").value.trim(),
      rankNote: $("prof-rank").value.trim(),
      portfolio: $("prof-portfolio").value.trim(),
      skills: skills,
      honors: honors
    };
    saveState();
    var msg = $("prof-save-msg");
    msg.textContent = "已保存到本地浏览器！";
    setTimeout(function () { msg.textContent = ""; }, 2500);
  }

  function renderExperienceList() {
    var wrap = $("exp-list-wrap");
    if (!state.experiences.length) {
      wrap.innerHTML = '<div class="banner info"><div>你还没有添加任何经历。可以点击上方「+ 新增一条经历」，或者使用「粘贴简历文本导入」「载入广电示例档案」。</div></div>';
      return;
    }
    wrap.innerHTML = state.experiences.map(function (exp) {
      var bullets = exp.bullets_long && exp.bullets_long.length ? exp.bullets_long : (exp.bullets_short || []);
      return '<div class="exp-card">'
        + '<div class="exp-card-head">'
        + '<div><strong style="font-size:15.5px">' + esc(exp.title) + '</strong>'
        + '<span class="hint" style="margin-left:8px">' + esc(exp.role) + (exp.time ? ' · ' + esc(exp.time) : '') + '</span></div>'
        + '<div class="row" style="margin-top:0">'
        + '<button class="btn sm ghost" onclick="RTVApp.openExpModal(\'' + esc(exp.id) + '\')">编辑</button>'
        + '<button class="btn sm danger" onclick="RTVApp.deleteExp(\'' + esc(exp.id) + '\')">删除</button>'
        + '</div></div>'
        + '<div class="tags" style="margin-top:8px">' + (exp.tags || []).map(function (t) {
          return '<span class="tag brand">' + esc(t) + '</span>';
        }).join("") + '</div>'
        + '<ul>' + bullets.map(function (b) { return '<li>' + esc(b) + '</li>'; }).join("") + '</ul>'
        + '</div>';
    }).join("");
  }

  function buildTagPicker(selectedTags) {
    var selectedMap = {};
    (selectedTags || []).forEach(function (t) { selectedMap[t.toLowerCase()] = true; });
    $("exp-tag-picker").innerHTML = DATA.TAG_PRESETS.map(function (g, idx) {
      return '<div class="tag-group tgroup-' + idx + '"><div class="tag-group-title">' + esc(g.group) + '</div>'
        + g.tags.map(function (tag) {
          var cls = selectedMap[tag.toLowerCase()] ? "selected" : "";
          return '<button type="button" class="tag-opt ' + cls + '" onclick="RTVApp.togglePickerTag(\'' + esc(tag) + '\')">' + esc(tag) + '</button>';
        }).join("")
        + '</div>';
    }).join("");
  }

  function parseTagsInput() {
    return $("exp-tags-input").value.split(/[,，、\s]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function togglePickerTag(tag) {
    var cur = parseTagsInput();
    var idx = -1;
    for (var i = 0; i < cur.length; i++) {
      if (cur[i].toLowerCase() === tag.toLowerCase()) { idx = i; break; }
    }
    if (idx !== -1) cur.splice(idx, 1);
    else cur.push(tag);
    $("exp-tags-input").value = cur.join(", ");
    buildTagPicker(cur);
  }

  function openExpModal(editId) {
    var target = editId ? state.experiences.filter(function (e) { return e.id === editId; })[0] : null;
    $("modal-exp-title").textContent = target ? "编辑经历" : "新增一条经历";
    $("exp-edit-id").value = target ? target.id : "";
    $("exp-title").value = target ? target.title : "";
    $("exp-role").value = target ? target.role : "";
    $("exp-time").value = target ? target.time : "";
    var tags = target ? (target.tags || []) : [];
    $("exp-tags-input").value = tags.join(", ");
    $("exp-bullets-long").value = target ? (target.bullets_long || []).join("\n") : "";
    $("exp-bullets-short").value = target ? (target.bullets_short || []).join("\n") : "";
    buildTagPicker(tags);
    $("modal-exp").classList.remove("hidden");
  }

  function saveExpFromModal() {
    var title = $("exp-title").value.trim();
    var role = $("exp-role").value.trim();
    if (!title) { alert("请填写项目/实习名称"); return; }

    var longBullets = $("exp-bullets-long").value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    var shortBullets = $("exp-bullets-short").value.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
    if (!longBullets.length && shortBullets.length) longBullets = shortBullets.slice();
    if (!shortBullets.length && longBullets.length) {
      shortBullets = longBullets.slice(0, 2).map(function (s) { return s.length > 72 ? s.slice(0, 70) + "…" : s; });
    }
    if (!longBullets.length) longBullets = [title + "（" + (role || "核心参与") + "）"];

    var tags = parseTagsInput();
    if (!tags.length) {
      tags = ENGINE.autoDetectTags([title, role].concat(longBullets).join(" "));
    }

    var editId = $("exp-edit-id").value;
    var record = {
      id: editId || ("exp_" + Date.now()),
      title: title,
      role: role || "核心参与",
      time: $("exp-time").value.trim(),
      tags: tags,
      bullets_long: longBullets,
      bullets_short: shortBullets
    };

    if (editId) {
      state.experiences = state.experiences.map(function (e) { return e.id === editId ? record : e; });
    } else {
      state.experiences.unshift(record);
    }

    saveState();
    closeModal("modal-exp");
    renderExperienceList();
  }

  function deleteExp(id) {
    if (!confirm("确认删除这条经历？")) return;
    state.experiences = state.experiences.filter(function (e) { return e.id !== id; });
    saveState();
    renderExperienceList();
  }

  function openImportModal() {
    $("modal-import").classList.remove("hidden");
  }

  function importTextAsExperiences(replace) {
    var raw = $("import-raw-text").value;
    var parsed = ENGINE.parseResumeTextToExperiences(raw);
    if (!parsed.length) {
      alert("未能识别出有效段落，请确保粘贴了经历标题和至少一行内容。");
      return;
    }
    state.experiences = replace ? parsed : parsed.concat(state.experiences);
    saveState();
    closeModal("modal-import");
    $("import-raw-text").value = "";
    renderExperienceList();
    if (state.activeTab === "tab-rec") renderRecommendations();
    if (state.activeTab === "tab-map") renderRoleMap();
    if (state.activeTab === "tab-jd" && $("jd-text").value.trim().length >= 30) runAnalyze();
    alert("成功导入 " + parsed.length + " 条经历模块！");
  }

  function loadSampleData() {
    state.profile = JSON.parse(JSON.stringify(DATA.SAMPLE_PROFILE));
    state.experiences = JSON.parse(JSON.stringify(DATA.SAMPLE_EXPERIENCES));
    saveState();
  }

  function loadSampleAndNotify() {
    if (state.experiences.length > 0 && !confirm("当前已有 " + state.experiences.length + " 条经历，载入示例将会覆盖当前档案和经历，确定继续吗？")) {
      return;
    }
    loadSampleData();
    if (state.activeTab === "tab-exp") {
      renderProfileForm();
      renderExperienceList();
    }
    if ($("jd-text").value.trim().length >= 30) runAnalyze();
  }

  function loadSampleAndRefreshMap() {
    loadSampleData();
    renderRoleMap();
  }

  function loadSampleAndRecommend() {
    loadSampleData();
    renderRecommendations();
  }

  function exportDataJson() {
    var payload = {
      exportedAt: new Date().toISOString(),
      profile: state.profile,
      experiences: state.experiences
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "广电经历库备份.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function importDataJson(inputEl) {
    var file = inputEl.files && inputEl.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var obj = JSON.parse(String(reader.result || ""));
        if (obj.profile) state.profile = Object.assign(defaultProfile(), obj.profile);
        if (Array.isArray(obj.experiences)) state.experiences = obj.experiences;
        saveState();
        renderProfileForm();
        renderExperienceList();
        alert("JSON 导入成功，共加载 " + state.experiences.length + " 条经历。");
      } catch (e) {
        alert("JSON 文件格式有误，无法解析。");
      }
      inputEl.value = "";
    };
    reader.readAsText(file, "utf-8");
  }

  function resetAllData() {
    if (!confirm("确定清空你的本地档案、经历库和历史记录吗？")) return;
    state.profile = defaultProfile();
    state.experiences = [];
    state.history = [];
    saveState();
    renderProfileForm();
    renderExperienceList();
    renderHistory();
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  // ---------------- 初始化 ----------------

  function init() {
    loadState();
    initSampleJDSelect();
    updateHeaderCount();
    renderHistory();

    // 绑定 tags 输入框变化以实时高亮预设按钮
    var tagsInput = $("exp-tags-input");
    if (tagsInput) {
      tagsInput.addEventListener("input", function () {
        buildTagPicker(parseTagsInput());
      });
    }
  }

  root.RTVApp = {
    switchTab: switchTab,
    fillSampleJD: fillSampleJD,
    clearJDForm: clearJDForm,
    runAnalyze: runAnalyze,
    toggleIncludeExp: toggleIncludeExp,
    toggleZeroModules: toggleZeroModules,
    moveExpOrder: moveExpOrder,
    generateGreeting: generateGreeting,
    switchGreetingOpener: switchGreetingOpener,
    copyGreeting: copyGreeting,
    openResumePreview: openResumePreview,
    refreshResumePreview: refreshResumePreview,
    updateResumePreviewColor: updateResumePreviewColor,
    printResume: printResume,
    downloadResumeHtml: downloadResumeHtml,
    replayHistory: replayHistory,
    clearHistory: clearHistory,
    selectMapCategory: selectMapCategory,
    selectMapRole: selectMapRole,
    renderRoleMapList: renderRoleMapList,
    testRoleSampleJD: testRoleSampleJD,
    jumpToMapRole: jumpToMapRole,
    saveProfileFromForm: saveProfileFromForm,
    openExpModal: openExpModal,
    saveExpFromModal: saveExpFromModal,
    deleteExp: deleteExp,
    togglePickerTag: togglePickerTag,
    openImportModal: openImportModal,
    importTextAsExperiences: importTextAsExperiences,
    loadSampleAndNotify: loadSampleAndNotify,
    loadSampleAndRefreshMap: loadSampleAndRefreshMap,
    loadSampleAndRecommend: loadSampleAndRecommend,
    exportDataJson: exportDataJson,
    importDataJson: importDataJson,
    resetAllData: resetAllData,
    closeModal: closeModal
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
