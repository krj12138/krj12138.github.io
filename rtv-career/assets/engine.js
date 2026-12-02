/* -*- coding: utf-8 -*- */
/**
 * 广播电视学 · JD 匹配、岗位能力评估、经历推荐与简历生成引擎
 * 纯前端零依赖实现，兼容 browser classic script 与 Node CommonJS
 */
(function (root) {
  "use strict";

  var DATA = (root.RTVMatch && root.RTVMatch.DATA)
    || (typeof require === "function" ? require("./data.js") : null);
  if (!DATA) {
    throw new Error("RTVMatch.DATA must be loaded before engine.js");
  }

  var TAG_TITLE_WEIGHT = 5;
  var TAG_WEIGHT = 3;
  var BREADTH_SOFT = 4.0;
  var DEPTH_REF = 110.0;
  var FALLBACK_BRAND = "#2F3437";

  var EDU_RELAX = [
    "本科或研究生", "本科及以上", "本科以上", "本科在读", "在读本科",
    "在校生", "专业不限", "不限专业", "学历不限", "不限学历", "大专及以上"
  ];
  var EDU_HARD = [
    "硕士及以上", "研究生及以上", "仅限硕士", "硕士学历", "硕士", "研究生", "博士"
  ];
  var SENT_SPLIT = /[。；;！!？?\n]+/;
  var RESP_HEAD = [
    "岗位职责", "工作职责", "职位描述", "工作内容", "岗位说明", "工作职责描述", "你将负责"
  ];

  var POSITIVE_RULES = [
    { words: ["专业不限", "不限专业", "学历不限", "不限学历", "大专及以上"], tag: "门槛宽松 · 跨专业可投" },
    { words: ["本科或研究生", "本科及以上", "在校生", "在读"], tag: "门槛宽松 · 本科在读可投" },
    { words: ["真实使用过 ai 产品", "真实使用过ai产品", "真实使用过", "愿意学", "愿意进一步了解"], tag: "看重实践热情 · 不卡过往大厂经历" },
    { words: ["不限毕业年份", "毕业年份不限", "不限届别", "不限年级"], tag: "不限毕业年份" }
  ];

  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function dedupeHits(target, more) {
    var seen = {};
    for (var i = 0; i < target.length; i++) {
      seen[String(target[i]).toLowerCase()] = true;
    }
    for (var j = 0; j < more.length; j++) {
      var val = String(more[j] || "").trim();
      var low = val.toLowerCase();
      if (val && !seen[low]) {
        target.push(val);
        seen[low] = true;
      }
    }
  }

  function moduleText(mod) {
    var parts = [mod.title || "", mod.role || ""];
    if (Array.isArray(mod.tags)) parts = parts.concat(mod.tags);
    if (Array.isArray(mod.bullets_long)) parts = parts.concat(mod.bullets_long);
    if (Array.isArray(mod.bullets_short)) parts = parts.concat(mod.bullets_short);
    return parts.join("\n");
  }

  /**
   * 学历门槛判定（逐句分析：放宽词优先，排除「硕士优先」，同句既放宽又卡死则标 ambiguous）
   */
  function eduSignals(jd) {
    var text = String(jd || "");
    var relaxedMap = {};
    var hard = [];
    var sameSentence = [];

    var sents = text.split(SENT_SPLIT);
    for (var i = 0; i < sents.length; i++) {
      var s = sents[i].trim();
      if (!s) continue;

      var rel = [];
      for (var r = 0; r < EDU_RELAX.length; r++) {
        if (s.indexOf(EDU_RELAX[r]) !== -1) rel.push(EDU_RELAX[r]);
      }

      var masked = s;
      for (var m = 0; m < EDU_RELAX.length; m++) {
        masked = masked.split(EDU_RELAX[m]).join("");
      }

      var hits = [];
      for (var h = 0; h < EDU_HARD.length; h++) {
        var hw = EDU_HARD[h];
        if (masked.indexOf(hw) !== -1) {
          var prioRe = new RegExp(escapeRegExp(hw) + "[^，,。；;]{0,6}优先");
          if (!prioRe.test(masked)) {
            hits.push(hw);
          }
        }
      }

      if (rel.length && hits.length) {
        sameSentence.push([rel[0], hits[0]]);
        for (var k = 0; k < rel.length; k++) relaxedMap[rel[k]] = true;
      } else if (rel.length) {
        for (var k2 = 0; k2 < rel.length; k2++) relaxedMap[rel[k2]] = true;
      } else if (hits.length) {
        var longest = hits[0];
        for (var k3 = 1; k3 < hits.length; k3++) {
          if (hits[k3].length > longest.length) longest = hits[k3];
        }
        hard.push({ word: longest, sentence: s });
      }
    }

    var relaxed = Object.keys(relaxedMap).sort();
    return {
      relaxed: relaxed,
      hard: hard,
      ambiguous: Boolean(sameSentence.length && (relaxed.length || hard.length)),
      same: sameSentence
    };
  }

  function positiveSignals(jdLower) {
    var out = [];
    var seenTags = {};
    for (var i = 0; i < POSITIVE_RULES.length; i++) {
      var rule = POSITIVE_RULES[i];
      var hit = [];
      for (var j = 0; j < rule.words.length; j++) {
        if (jdLower.indexOf(rule.words[j]) !== -1) hit.push(rule.words[j]);
      }
      if (hit.length && !seenTags[rule.tag]) {
        seenTags[rule.tag] = true;
        out.push({
          tag: rule.tag,
          why: hit.slice(0, 2).map(function (w) { return "「" + w + "」"; }).join("、")
        });
      }
    }
    return out;
  }

  function jdQuality(jd) {
    var raw = String(jd || "");
    var chars = raw.replace(/\s+/g, "").length;
    var hasResp = false;
    for (var i = 0; i < RESP_HEAD.length; i++) {
      if (raw.indexOf(RESP_HEAD[i]) !== -1) {
        hasResp = true;
        break;
      }
    }
    var reasons = [];
    if (chars < 200) reasons.push("正文只有 " + chars + " 字");
    if (!hasResp) reasons.push("缺「岗位职责」段");
    return {
      complete: reasons.length === 0,
      chars: chars,
      reasons: reasons,
      notice: reasons.length ? ("JD 文本不完整（" + reasons.join("；") + "），评分仅供参考") : ""
    };
  }

  /**
   * 评估单条经历模块对 JD 的得分与可解释依据
   */
  function scoreModule(mod, jdLower) {
    var text = moduleText(mod).toLowerCase();
    var titleLower = String(mod.title || "").toLowerCase();
    var jd = String(jdLower || "").toLowerCase();

    var score = 0;
    var hits = [];
    var groups = [];

    // 1) Tag 直配
    var tags = Array.isArray(mod.tags) ? mod.tags : [];
    for (var i = 0; i < tags.length; i++) {
      var tag = String(tags[i] || "").trim();
      var tagL = tag.toLowerCase();
      if (tagL && jd.indexOf(tagL) !== -1) {
        score += (titleLower.indexOf(tagL) !== -1) ? TAG_TITLE_WEIGHT : TAG_WEIGHT;
        dedupeHits(hits, [tag]);
      }
    }

    // 2) 15 组语义同义组
    for (var gIdx = 0; gIdx < DATA.SYNONYM_GROUPS.length; gIdx++) {
      var g = DATA.SYNONYM_GROUPS[gIdx];
      var jdHit = null;
      for (var j = 0; j < g.jd.length; j++) {
        if (jd.indexOf(g.jd[j]) !== -1) {
          jdHit = g.jd[j];
          break;
        }
      }
      if (!jdHit) continue;

      var modHits = [];
      for (var m = 0; m < g.module.length; m++) {
        if (text.indexOf(g.module[m].toLowerCase()) !== -1) {
          modHits.push(g.module[m]);
        }
      }
      if (!modHits.length) continue;

      score += g.weight;
      groups.push({ name: g.name, via: jdHit, weight: g.weight });
      dedupeHits(hits, modHits.slice(0, 3));
    }

    // 3) 通用方向加权（当 JD 命中某方向词且经历自身至少命中 2 个该方向信号词）
    var boosts = [];
    for (var bIdx = 0; bIdx < DATA.DOMAIN_BOOST_RULES.length; bIdx++) {
      var b = DATA.DOMAIN_BOOST_RULES[bIdx];
      var jdWhy = null;
      for (var k = 0; k < b.jdKeywords.length; k++) {
        if (jd.indexOf(b.jdKeywords[k]) !== -1) {
          jdWhy = b.jdKeywords[k];
          break;
        }
      }
      if (!jdWhy) continue;

      var modSigCount = 0;
      for (var s = 0; s < b.modSignals.length; s++) {
        if (text.indexOf(b.modSignals[s].toLowerCase()) !== -1) {
          modSigCount++;
        }
      }
      if (modSigCount >= 2) {
        score += b.points;
        boosts.push({ name: b.name, points: b.points, via: jdWhy });
      }
    }

    return { score: score, hits: hits, boosts: boosts, groups: groups };
  }

  function extractChineseInt(str) {
    var map = { "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10, "十二": 12 };
    if (map[str] !== undefined) return map[str];
    var n = parseInt(str, 10);
    return isNaN(n) ? null : n;
  }

  /**
   * 核心：分析 JD 与用户当前经历库 + 个人档案的匹配度
   */
  function analyzeJD(opts) {
    var o = opts || {};
    var company = String(o.company || "").trim() || "未命名公司";
    var role = String(o.role || "").trim() || "目标岗位";
    var jd = String(o.jd || "").trim();
    var jdLower = jd.toLowerCase();
    var experiences = Array.isArray(o.experiences) ? o.experiences : [];
    var profile = o.profile || {};
    var userGradYear = String(profile.gradYear || "2028").trim();
    var userDegree = String(profile.degree || "本科在读").trim();
    var userDays = Number(profile.daysPerWeek || 4);
    var userMonths = Number(profile.months || 3);

    var brandColor = resolveBrandColor(company, o.brandColor);
    var quality = jdQuality(jd);
    var edu = eduSignals(jd);
    var positives = positiveSignals(jdLower);

    // 动态门槛检查
    var risks = [];
    var hardKinds = [];

    // 1. 届别门槛：匹配「202X届」
    var gradMatch = jd.match(/(202[5-9]|2030)(?=\s*届)/);
    if (gradMatch) {
      var reqYear = gradMatch[1];
      if (userGradYear && reqYear !== userGradYear) {
        hardKinds.push("届别");
        risks.push({
          level: "hard",
          kind: "届别",
          text: "JD 写明「" + reqYear + " 届」，而你的档案届别是 " + userGradYear + " 届；需确认是否为日常实习或可跨届投递"
        });
      } else if (userGradYear && reqYear === userGradYear) {
        positives.push({ tag: "届别完全吻合", why: "「" + reqYear + " 届」" });
      }
    }

    // 2. 学历门槛（若同学为硕士在读则硕士门槛不卡死）
    var isMasterOrAbove = /硕士|研究生|博士/.test(userDegree);
    if (edu.hard.length && !isMasterOrAbove) {
      var e0 = edu.hard[0];
      hardKinds.push("学历");
      risks.push({
        level: "hard",
        kind: "学历",
        text: "JD 写「" + e0.word + "」，当前档案学历为「" + userDegree + "」，投递前可先私信 HR 确认是否有放宽空间"
      });
    } else if (edu.hard.length && isMasterOrAbove) {
      positives.push({ tag: "学历符合要求", why: "「" + edu.hard[0].word + "」" });
    }
    if (edu.ambiguous && !isMasterOrAbove) {
      var pair = edu.same[0];
      risks.push({
        level: "soft",
        kind: "学历存疑",
        text: "JD 同一句里既写「" + pair[0] + "」又写「" + pair[1] + "」，本科大概率可投，建议打招呼时顺便确认"
      });
    }

    // 3. 每周出勤天数
    var dayMatch = jd.match(/(?:每周|一周)\s*([3-6三四五六])(?:\s*[-~至到]\s*[4-7四五六七])?\s*天|全勤/);
    if (dayMatch) {
      var reqDays = dayMatch[0].indexOf("全勤") !== -1 ? 5 : extractChineseInt(dayMatch[1]);
      if (reqDays && userDays < reqDays) {
        risks.push({
          level: "soft",
          kind: "每周天数",
          text: "JD 要求「" + dayMatch[0] + "」，你当前设置的可到岗天数为每周 " + userDays + " 天，面试时需提前沟通协调"
        });
      }
    }

    // 4. 实习时长
    var durMatch = jd.match(/([1-9六七八九十]|12)\s*个月|半年以上/);
    if (durMatch) {
      var reqMonths = durMatch[0].indexOf("半年") !== -1 ? 6 : extractChineseInt(durMatch[1]);
      if (reqMonths && userMonths < reqMonths) {
        risks.push({
          level: "soft",
          kind: "实习时长",
          text: "JD 要求「" + durMatch[0] + "」，你当前计划实习 " + userMonths + " 个月，建议评估课业或提前沟通"
        });
      }
    }

    // 对每一条用户经历评分
    var scored = [];
    for (var i = 0; i < experiences.length; i++) {
      var mod = experiences[i];
      var d = scoreModule(mod, jdLower);
      scored.push({
        id: mod.id,
        title: mod.title || "未命名经历",
        role: mod.role || "",
        time: mod.time || "",
        score: d.score,
        hits: d.hits,
        boosts: d.boosts,
        groups: d.groups,
        idx: i
      });
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });

    // 汇总命中关键词与经历词库
    var allHits = [];
    var hitBestScore = {};
    var haveAllText = [];
    for (var x = 0; x < experiences.length; x++) {
      haveAllText.push(moduleText(experiences[x]).toLowerCase());
    }
    var joinedCorpus = haveAllText.join("\n");

    for (var sIdx = 0; sIdx < scored.length; sIdx++) {
      var item = scored[sIdx];
      for (var hIdx = 0; hIdx < item.hits.length; hIdx++) {
        var tagName = item.hits[hIdx];
        if (hitBestScore[tagName] === undefined) {
          allHits.push(tagName);
          hitBestScore[tagName] = item.score;
        } else if (item.score > hitBestScore[tagName]) {
          hitBestScore[tagName] = item.score;
        }
      }
    }

    // 未命中的关键要求（JD 出现、但经历库全部正文/tag 里都没有支撑词）
    var misses = [];
    var dictKeys = Object.keys(DATA.REQUIREMENT_DICT);
    for (var dIdx = 0; dIdx < dictKeys.length; dIdx++) {
      var kw = dictKeys[dIdx];
      if (jdLower.indexOf(kw) === -1) continue;
      var entry = DATA.REQUIREMENT_DICT[kw];
      var supports = entry.support || [];
      var covered = false;
      for (var sp = 0; sp < supports.length; sp++) {
        if (joinedCorpus.indexOf(supports[sp].toLowerCase()) !== -1) {
          covered = true;
          break;
        }
      }
      if (!covered) {
        misses.push({ keyword: kw, tip: entry.tip || "" });
      }
    }

    // 能力匹配分（仅当有经历时才计算有效能力分）
    var noExperiences = experiences.length === 0;
    var score = 0;
    var rawScore = 0;
    var verdict = "需先填写经历";
    var verdictNote = "";
    var gate = {
      kinds: hardKinds,
      blocked: hardKinds.length > 0,
      label: hardKinds.length ? hardKinds.map(function (k) { return k + "卡死"; }).join(" / ") : "无",
      reason: hardKinds.indexOf("届别") !== -1
        ? "非对应届别，投递可能进不了网申流程"
        : (hardKinds.length ? "可先私信 HR 确认是否有放宽空间" : "硬性门槛没卡你")
    };
    var conclusion = "";

    if (!noExperiences) {
      var top3 = 0;
      for (var t = 0; t < Math.min(3, scored.length); t++) {
        top3 += scored[t].score;
      }
      var breadth = allHits.length / (allHits.length + BREADTH_SOFT);
      var depth = Math.min(1.0, top3 / DEPTH_REF);
      rawScore = 100.0 * (0.55 * breadth + 0.45 * depth);
      score = Math.max(5, Math.min(99, Math.round(rawScore)));

      if (score < 50) {
        verdict = "暂不建议";
      } else if (hardKinds.indexOf("届别") !== -1) {
        verdict = "不建议";
      } else if (hardKinds.length > 0) {
        verdict = "可试";
      } else if (score >= 75) {
        verdict = "建议投";
      } else {
        verdict = "可试";
      }

      if (hardKinds.length) {
        verdictNote = "硬门槛：" + hardKinds.join(" / ");
        conclusion = "能力匹配 " + score + " · 门槛：" + gate.label + " → " + verdict + "（" + gate.reason + "）";
      } else if (risks.length) {
        verdictNote = "可试：" + risks.map(function (r) { return r.kind; }).join(" / ");
        conclusion = "能力匹配 " + score + " · 门槛：无 → " + verdict + "（留意 " + risks.length + " 条软风险）";
      } else {
        conclusion = "能力匹配 " + score + " · 门槛：无 → " + verdict;
      }
    } else {
      conclusion = "已为你解析 JD 门槛与岗位核心要求；添加个人经历后即可计算专属能力匹配分。";
    }

    return {
      company: company,
      role: role,
      noExperiences: noExperiences,
      score: score,
      ability: score,
      raw: Math.round(rawScore),
      verdict: verdict,
      verdictNote: verdictNote,
      gate: gate,
      conclusion: conclusion,
      jdQuality: quality,
      positives: positives,
      edu: edu,
      hits: allHits.map(function (t) { return { tag: t, score: hitBestScore[t] || 0 }; }),
      misses: misses,
      risks: risks,
      order: scored,
      brandColor: brandColor
    };
  }

  /**
   * 功能 2：评估某一目标岗位的能力地图（连续深浅度模型 + 三态分级：支撑扎实/初步具备/待补充）
   */
  function evaluateRoleReadiness(roleObj, experiences) {
    var exps = Array.isArray(experiences) ? experiences : [];
    var hasExp = exps.length > 0;
    var expTexts = exps.map(function (e) {
      var titleTags = [e.title || "", e.role || ""]
        .concat(Array.isArray(e.tags) ? e.tags : [])
        .join(" ")
        .toLowerCase();
      return {
        id: e.id,
        title: e.title || "未命名经历",
        text: moduleText(e).toLowerCase(),
        titleTags: titleTags
      };
    });

    var compResults = [];
    var totalWeight = 0;
    var weightedStrength = 0;

    var comps = roleObj.competencies || [];
    for (var i = 0; i < comps.length; i++) {
      var c = comps[i];
      var w = c.level === "core" ? 2 : 1;
      totalWeight += w;

      var kws = c.keywords || [];
      var matchedModules = [];
      var matchedWordsMap = {};
      var maxModScore = 0;
      var maxHitsInSingleMod = 0;

      if (hasExp) {
        for (var e = 0; e < expTexts.length; e++) {
          var hitsForMod = [];
          var modScore = 0;
          for (var k = 0; k < kws.length; k++) {
            var kw = kws[k];
            var kwLow = kw.toLowerCase();
            if (expTexts[e].text.indexOf(kwLow) !== -1) {
              hitsForMod.push(kw);
              matchedWordsMap[kw] = true;
              modScore += 1;
              if (expTexts[e].titleTags.indexOf(kwLow) !== -1) {
                modScore += 0.5;
              }
            }
          }
          if (hitsForMod.length) {
            matchedModules.push({ id: expTexts[e].id, title: expTexts[e].title, hits: hitsForMod });
            if (modScore > maxModScore) maxModScore = modScore;
            if (hitsForMod.length > maxHitsInSingleMod) maxHitsInSingleMod = hitsForMod.length;
          }
        }
      }

      var matchedWords = Object.keys(matchedWordsMap);
      var strength = 0;
      var status = null;
      var covered = null;

      if (hasExp) {
        var uniqueRatio = matchedWords.length / Math.max(1, Math.min(kws.length, 6));
        var bestModDepth = Math.min(1, maxModScore / Math.max(1, Math.min(kws.length, 4)));
        strength = Math.min(1, 0.55 * uniqueRatio + 0.45 * bestModDepth);

        if (matchedWords.length === 1) {
          strength = Math.min(strength, 0.30);
        } else if (matchedWords.length === 2 && maxHitsInSingleMod < 2) {
          strength = Math.min(strength, 0.45);
        }

        if (strength >= 0.62) {
          status = "strong";
          covered = true;
        } else if (strength >= 0.25) {
          status = "partial";
          covered = false;
        } else {
          status = "missing";
          covered = false;
        }
        weightedStrength += strength * w;
      }

      compResults.push({
        name: c.name,
        level: c.level,
        desc: c.desc,
        keywords: kws,
        howToBuild: c.howToBuild,
        covered: covered,
        status: status,
        strength: hasExp ? Math.round(strength * 100) : null,
        matchedModules: matchedModules,
        matchedWords: matchedWords
      });
    }

    var readiness = hasExp && totalWeight > 0 ? Math.round((weightedStrength / totalWeight) * 100) : null;
    return {
      hasExperiences: hasExp,
      readiness: readiness,
      competencies: compResults
    };
  }

  /**
   * 功能 3：根据用户已有经历，评估并推荐 16 个适配岗位
   */
  function recommendRoles(experiences, rolesCatalog) {
    var exps = Array.isArray(experiences) ? experiences : [];
    var catalog = rolesCatalog || DATA.ROLES_CATALOG;
    if (!exps.length) return [];

    var expCorpus = exps.map(function (e) {
      return {
        id: e.id,
        title: e.title || "未命名经历",
        role: e.role || "",
        text: moduleText(e).toLowerCase(),
        tagsLower: (e.tags || []).map(function (t) { return String(t).toLowerCase(); })
      };
    });
    var fullCorpus = expCorpus.map(function (x) { return x.text; }).join("\n");

    var results = [];
    for (var i = 0; i < catalog.length; i++) {
      var roleObj = catalog[i];
      var evalRes = evaluateRoleReadiness(roleObj, exps);

      // 关键词深度分（区分 high / medium / low）
      var mk = roleObj.matchKeywords || { high: [], medium: [], low: [] };
      var kwMaxPoints = (mk.high.length * 4) + (mk.medium.length * 2) + (mk.low.length * 1);
      var kwHitPoints = 0;
      var matchedKeywords = [];

      var tiers = [
        { list: mk.high || [], pts: 4 },
        { list: mk.medium || [], pts: 2 },
        { list: mk.low || [], pts: 1 }
      ];
      for (var t = 0; t < tiers.length; t++) {
        for (var k = 0; k < tiers[t].list.length; k++) {
          var kw = tiers[t].list[k];
          if (fullCorpus.indexOf(kw.toLowerCase()) !== -1) {
            kwHitPoints += tiers[t].pts;
            if (matchedKeywords.indexOf(kw) === -1) matchedKeywords.push(kw);
          }
        }
      }
      var kwScore = kwMaxPoints > 0 ? Math.min(100, Math.round((kwHitPoints / (kwMaxPoints * 0.88)) * 100)) : 0;

      // 计算最能支撑该岗位的 Top 3 经历
      var modScores = [];
      for (var eIdx = 0; eIdx < expCorpus.length; eIdx++) {
        var ec = expCorpus[eIdx];
        var mScore = 0;
        var mHits = [];
        for (var h = 0; h < (mk.high || []).length; h++) {
          var hw = mk.high[h];
          if (ec.text.indexOf(hw.toLowerCase()) !== -1) {
            mScore += ec.tagsLower.indexOf(hw.toLowerCase()) !== -1 ? 6 : 4;
            if (mHits.indexOf(hw) === -1) mHits.push(hw);
          }
        }
        for (var m = 0; m < (mk.medium || []).length; m++) {
          var mw = mk.medium[m];
          if (ec.text.indexOf(mw.toLowerCase()) !== -1) {
            mScore += 2;
            if (mHits.indexOf(mw) === -1) mHits.push(mw);
          }
        }
        if (mScore > 0) {
          modScores.push({ id: ec.id, title: ec.title, role: ec.role, score: mScore, hits: mHits.slice(0, 6) });
        }
      }
      modScores.sort(function (a, b) { return b.score - a.score; });

      var top1Score = modScores[0] ? modScores[0].score : 0;
      var top2Score = modScores[1] ? modScores[1].score : 0;
      var focusScore = Math.min(100, Math.round(((top1Score + 0.5 * top2Score) / 38) * 100));

      var compScore = evalRes.readiness !== null ? evalRes.readiness : 0;
      var finalScore = Math.max(5, Math.min(96, Math.round(0.45 * compScore + 0.30 * kwScore + 0.25 * focusScore)));

      var tierLabel = finalScore >= 72 ? "主投推荐" : (finalScore >= 50 ? "可延伸尝试" : "需补关键经历");
      var strongComps = evalRes.competencies.filter(function (c) { return c.status === "strong"; });
      if (!strongComps.length) {
        var partialComps = evalRes.competencies.filter(function (c) { return c.status === "partial"; })
          .sort(function (a, b) { return (b.strength || 0) - (a.strength || 0); });
        if (partialComps.length) strongComps = [partialComps[0]];
      }

      var gapComps = evalRes.competencies.filter(function (c) { return c.status !== "strong"; });
      gapComps.sort(function (a, b) {
        var aMiss = a.status === "missing" ? 0 : 1;
        var bMiss = b.status === "missing" ? 0 : 1;
        if (aMiss !== bMiss) return aMiss - bMiss;
        var aCore = a.level === "core" ? 0 : 1;
        var bCore = b.level === "core" ? 0 : 1;
        if (aCore !== bCore) return aCore - bCore;
        return (a.strength || 0) - (b.strength || 0);
      });

      results.push({
        role: roleObj,
        score: finalScore,
        tier: tierLabel,
        readiness: compScore,
        matchedKeywords: matchedKeywords.slice(0, 10),
        topExperiences: modScores.slice(0, 3),
        matchedCompetencies: strongComps.map(function (c) { return c.name; }),
        priorityGaps: gapComps.slice(0, 2).map(function (c) {
          return { name: c.name, level: c.level, status: c.status, strength: c.strength, howToBuild: c.howToBuild };
        })
      });
    }

    results.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (b.readiness || 0) - (a.readiness || 0);
    });
    return results;
  }

  // ---------------- 品牌色解析与自适应压暗 ----------------

  function hexToRgb(hex) {
    var h = String(hex || "").trim().replace(/^#/, "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16)
    ];
  }

  function rgbToHex(rgb) {
    return "#" + rgb.map(function (c) {
      var v = Math.round(Math.max(0, Math.min(255, c)));
      var s = v.toString(16);
      return s.length === 1 ? "0" + s : s;
    }).join("");
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h, s, l = (max + min) / 2;
    if (max === min) {
      h = s = 0;
    } else {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    var r, g, b;
    if (s === 0) {
      r = g = b = l;
    } else {
      var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return [r * 255, g * 255, b * 255];
  }

  function luminance(rgb) {
    function ch(c) {
      c = c / 255.0;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
  }

  function normalizeBrand(hexColor) {
    var rgb = hexToRgb(hexColor) || hexToRgb(FALLBACK_BRAND);
    var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    var h = hsl[0], s = hsl[1], l = hsl[2];
    var lum = luminance(rgb);
    if (lum > 0.55) l = Math.min(l, 0.40);
    if (l < 0.18) l = 0.28;
    var brand = hslToRgb(h, s, l);
    var soft = [
      brand[0] * 0.10 + 255 * 0.90,
      brand[1] * 0.10 + 255 * 0.90,
      brand[2] * 0.10 + 255 * 0.90
    ];
    var textRgb = luminance(brand) > 0.18
      ? hslToRgb(h, s, Math.min(l, 0.32))
      : brand;
    var brandHex = rgbToHex(brand);
    var rawHex = rgbToHex(rgb);
    return {
      brand: brandHex,
      soft: rgbToHex(soft),
      text: rgbToHex(textRgb),
      raw: rawHex,
      darkened: brandHex !== rawHex
    };
  }

  function resolveBrandColor(company, customHex) {
    if (customHex && hexToRgb(customHex)) {
      var c1 = normalizeBrand(customHex);
      c1.fallback = false;
      c1.origin = "手动指定色值 " + c1.raw;
      return c1;
    }
    var name = String(company || "").trim();
    var matchedName = null;
    var record = null;

    if (name) {
      if (DATA.BRANDS[name]) {
        matchedName = name;
        record = DATA.BRANDS[name];
      } else {
        var low = name.toLowerCase();
        var aliasKeys = Object.keys(DATA.BRAND_ALIASES);
        for (var a = 0; a < aliasKeys.length; a++) {
          if (aliasKeys[a].toLowerCase() === low) {
            var target = DATA.BRAND_ALIASES[aliasKeys[a]];
            if (DATA.BRANDS[target]) {
              matchedName = target;
              record = DATA.BRANDS[target];
              break;
            }
          }
        }
        if (!record) {
          var companyKeys = Object.keys(DATA.BRANDS).sort(function (x, y) { return y.length - x.length; });
          for (var c = 0; c < companyKeys.length; c++) {
            if (name.indexOf(companyKeys[c]) !== -1) {
              matchedName = companyKeys[c];
              record = DATA.BRANDS[companyKeys[c]];
              break;
            }
          }
        }
      }
    }

    if (record && record.brand_hex && hexToRgb(record.brand_hex)) {
      var c2 = normalizeBrand(record.brand_hex);
      c2.fallback = false;
      c2.origin = matchedName + " · " + (record.source || "品牌主色");
      return c2;
    }

    var fb = normalizeBrand(FALLBACK_BRAND);
    fb.fallback = true;
    fb.origin = record
      ? (matchedName + " · " + record.source)
      : (name ? ("未收录「" + name + "」品牌色，使用中性深灰兜底") : "中性深灰默认配色");
    return fb;
  }

  // ---------------- 通用打招呼话术生成器 ----------------

  function detectGreetingStyle(jd, role) {
    var roleLow = String(role || "").toLowerCase();
    var jdLow = String(jd || "").toLowerCase();
    var keys = Object.keys(DATA.GREETING_STYLES);

    // 优先看岗位名，再看 JD 正文
    var sources = [roleLow, jdLow];
    for (var s = 0; s < sources.length; s++) {
      var src = sources[s];
      if (!src) continue;
      var bestId = null;
      var bestLen = 0;
      for (var i = 0; i < keys.length; i++) {
        var st = DATA.GREETING_STYLES[keys[i]];
        for (var j = 0; j < (st.matchKeywords || []).length; j++) {
          var kw = st.matchKeywords[j].toLowerCase();
          if (src.indexOf(kw) !== -1 && kw.length > bestLen) {
            bestLen = kw.length;
            bestId = keys[i];
          }
        }
      }
      if (bestId) return bestId;
    }
    return "content_ops";
  }

  function compactBulletForGreeting(exp) {
    var src = (exp.bullets_short && exp.bullets_short[0])
      || (exp.bullets_long && exp.bullets_long[0])
      || exp.title
      || "";
    var clean = String(src).trim().replace(/[。；;]+$/, "");
    if (clean.length > 52) clean = clean.slice(0, 50) + "…";
    return clean ? clean + "。" : "";
  }

  var STYLE_DEFAULT_KEYWORDS = {
    content_ops: ["内容运营", "数据复盘", "选题增长"],
    video_production: ["视频编导", "拍摄剪辑", "分镜成片"],
    aigc: ["AIGC创作", "分镜控图", "剪辑成片"],
    media_editorial: ["新闻采写", "融媒排版", "人物专访"],
    brand_pr: ["品牌宣发", "活动统筹", "传播文案"],
    product_research: ["用户研究", "访谈调研", "原型拆解"]
  };

  function buildKeywordLead(orderedExps, scoredOrder, styleId, openerIndex) {
    var pool = [];
    var seen = {};
    var addWord = function (w) {
      var s = String(w || "").trim();
      if (!s || s.length > 6) return;
      var low = s.toLowerCase();
      if (!seen[low]) {
        seen[low] = true;
        pool.push(s);
      }
    };

    // 先从当前 JD 最高分模块命中的关键词取，再从 Top 经历的 tags 取
    for (var i = 0; i < Math.min(2, scoredOrder.length); i++) {
      var hits = scoredOrder[i].hits || [];
      for (var h = 0; h < hits.length; h++) addWord(hits[h]);
    }
    for (var e = 0; e < Math.min(2, orderedExps.length); e++) {
      var tags = orderedExps[e].tags || [];
      for (var t = 0; t < tags.length; t++) addWord(tags[t]);
    }
    var fallbacks = STYLE_DEFAULT_KEYWORDS[styleId] || STYLE_DEFAULT_KEYWORDS.content_ops;
    for (var f = 0; f < fallbacks.length; f++) addWord(fallbacks[f]);

    // 根据 openerIndex 轻微轮换起始组合，让「换个开头版本」同样生效
    var shift = pool.length > 2 ? (Number(openerIndex || 0) % Math.min(3, pool.length - 1)) : 0;
    var rotated = pool.slice(shift).concat(pool.slice(0, shift));

    var picked = [];
    var totalChars = 0;
    for (var k = 0; k < rotated.length; k++) {
      var nextLen = totalChars + rotated[k].length + (picked.length > 0 ? 1 : 0);
      if (nextLen <= 10 || picked.length === 0) {
        picked.push(rotated[k]);
        totalChars = nextLen;
        if (totalChars >= 8) break;
      }
    }
    return picked.join("·");
  }

  function composeGreeting(opts) {
    var o = opts || {};
    var profile = o.profile || {};
    var experiences = Array.isArray(o.experiences) ? o.experiences : [];
    var scoredOrder = Array.isArray(o.scoredOrder) ? o.scoredOrder : [];
    var styleId = o.styleId && DATA.GREETING_STYLES[o.styleId]
      ? o.styleId
      : detectGreetingStyle(o.jd, o.role);
    var tpl = DATA.GREETING_STYLES[styleId];
    var openerMode = o.openerMode === "standard" ? "standard" : "keywords";

    var school = profile.school || "本校";
    var major = profile.major || "广播电视学";
    var gradYear = profile.gradYear || "2028";
    var start = profile.startDate || "近期";
    var days = String(profile.daysPerWeek || 4);
    var months = (profile.months || 3) + "个月以上";
    var roleTitle = String(o.role || "").trim() || "该实习岗位";

    // 找得分最高（或靠前）的经历拼装 1-2 条亮点证据，控制总字数 ≤ 150
    var byId = {};
    for (var i = 0; i < experiences.length; i++) byId[experiences[i].id] = experiences[i];

    var orderedExps = [];
    if (scoredOrder.length) {
      for (var j = 0; j < scoredOrder.length; j++) {
        var ref = byId[scoredOrder[j].id];
        if (ref) orderedExps.push(ref);
      }
    } else {
      orderedExps = experiences.slice();
    }

    var openerIdx = Number(o.openerIndex || 0) % tpl.openers.length;
    var opener = "";
    var keywordLead = "";
    if (openerMode === "keywords") {
      keywordLead = buildKeywordLead(orderedExps, scoredOrder, styleId, o.openerIndex);
      opener = "【" + keywordLead + "】" + school + major + gradYear + "届，应聘" + roleTitle + "。";
    } else {
      opener = tpl.openers[openerIdx]
        .replace(/\{\{school\}\}/g, school)
        .replace(/\{\{major\}\}/g, major)
        .replace(/\{\{gradYear\}\}/g, gradYear)
        .replace(/\{\{role\}\}/g, roleTitle);
    }

    var closer = tpl.closer
      .replace(/\{\{start\}\}/g, start)
      .replace(/\{\{days\}\}/g, days)
      .replace(/\{\{months\}\}/g, months);

    var maxLen = 150;
    var chosenText = [];
    var usedTitles = [];
    for (var k = 0; k < orderedExps.length; k++) {
      if (chosenText.length >= 2) break;
      var line = compactBulletForGreeting(orderedExps[k]);
      if (!line) continue;
      if (chosenText.length === 0) {
        chosenText.push(line);
        usedTitles.push(orderedExps[k].title);
      } else if ((opener + chosenText.join("") + line + closer).length <= maxLen) {
        chosenText.push(line);
        usedTitles.push(orderedExps[k].title);
      }
    }

    var text = opener + chosenText.join("") + closer;
    return {
      styleId: styleId,
      openerMode: openerMode,
      keywordLead: keywordLead,
      leadPreview: text.slice(0, 10),
      label: tpl.label,
      text: text,
      length: text.length,
      maxLen: maxLen,
      usedExperiences: usedTitles,
      avoid: tpl.avoid || [],
      styles: Object.keys(DATA.GREETING_STYLES).map(function (id) {
        return { id: id, label: DATA.GREETING_STYLES[id].label };
      })
    };
  }

  // ---------------- 粘贴简历文本快速解析器 ----------------

  function autoDetectTags(text) {
    var low = String(text || "").toLowerCase();
    var found = [];
    var seen = {};
    for (var g = 0; g < DATA.TAG_PRESETS.length; g++) {
      var list = DATA.TAG_PRESETS[g].tags;
      for (var i = 0; i < list.length; i++) {
        var tag = list[i];
        if (low.indexOf(tag.toLowerCase()) !== -1 && !seen[tag.toLowerCase()]) {
          found.push(tag);
          seen[tag.toLowerCase()] = true;
        }
      }
    }
    return found.slice(0, 12);
  }

  function parseResumeTextToExperiences(rawText) {
    var text = String(rawText || "").replace(/\r\n/g, "\n").trim();
    if (!text) return [];

    // 先按连续空行分段；如果只有一大段，再尝试按日期行或项目编号行拆分
    var blocks = text.split(/\n{2,}/).map(function (b) { return b.trim(); }).filter(Boolean);
    if (blocks.length === 1) {
      var lines = blocks[0].split("\n");
      var splitBlocks = [];
      var cur = [];
      for (var i = 0; i < lines.length; i++) {
        var ln = lines[i].trim();
        var looksLikeHeader = i > 0 && cur.length > 1 && (
          /^(?:[一二三四五六七八九十]+、|\d+[.、\)])/.test(ln) ||
          /20\d{2}[./年]\d{1,2}/.test(ln)
        );
        if (looksLikeHeader) {
          splitBlocks.push(cur.join("\n"));
          cur = [ln];
        } else if (ln) {
          cur.push(ln);
        }
      }
      if (cur.length) splitBlocks.push(cur.join("\n"));
      if (splitBlocks.length > 1) blocks = splitBlocks;
    }

    var parsed = [];
    for (var b = 0; b < blocks.length; b++) {
      var bLines = blocks[b].split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      if (!bLines.length) continue;

      var header = bLines[0];
      var timeMatch = header.match(/(20\d{2}[./年]\d{1,2}(?:\s*[-–~至到]\s*(?:20\d{2}[./年]\d{1,2}|至今|现在))?)/);
      var time = timeMatch ? timeMatch[1].trim() : "";
      var cleanHeader = time ? header.replace(time, "").trim() : header;
      cleanHeader = cleanHeader.replace(/^[一二三四五六七八九十]+、|^\d+[.、\)]\s*/, "").trim();

      var title = cleanHeader || ("导入经历 " + (b + 1));
      var role = "";
      var sepMatch = cleanHeader.match(/\s*[|｜/—–-]{1,2}\s*/);
      if (sepMatch) {
        var idx = cleanHeader.indexOf(sepMatch[0]);
        title = cleanHeader.slice(0, idx).trim() || title;
        role = cleanHeader.slice(idx + sepMatch[0].length).trim();
      }

      var bullets = [];
      for (var k = 1; k < bLines.length; k++) {
        var item = bLines[k].replace(/^[-•●▪·*\d.、]+\s*/, "").trim();
        if (item) bullets.push(item);
      }
      if (!bullets.length && cleanHeader) {
        bullets.push(cleanHeader);
      }

      var allBlockText = [title, role].concat(bullets).join(" ");
      var shortBullets = bullets.slice(0, 2).map(function (s) {
        return s.length > 72 ? s.slice(0, 70) + "…" : s;
      });

      parsed.push({
        id: "imp_" + Date.now() + "_" + b,
        title: title,
        role: role || "核心参与",
        time: time || "时间待补充",
        tags: autoDetectTags(allBlockText),
        bullets_long: bullets,
        bullets_short: shortBullets
      });
    }
    return parsed;
  }

  var ENGINE = {
    eduSignals: eduSignals,
    positiveSignals: positiveSignals,
    jdQuality: jdQuality,
    scoreModule: scoreModule,
    analyzeJD: analyzeJD,
    evaluateRoleReadiness: evaluateRoleReadiness,
    recommendRoles: recommendRoles,
    resolveBrandColor: resolveBrandColor,
    detectGreetingStyle: detectGreetingStyle,
    composeGreeting: composeGreeting,
    parseResumeTextToExperiences: parseResumeTextToExperiences,
    autoDetectTags: autoDetectTags
  };

  root.RTVMatch = root.RTVMatch || {};
  root.RTVMatch.Engine = ENGINE;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = ENGINE;
  }
})(typeof window !== "undefined" ? window : globalThis);
