(function () {
  "use strict";

  const STOPWORDS = new Set([
    "a", "about", "am", "an", "and", "any", "are", "as", "at", "be", "been",
    "by", "can", "could", "do", "does", "for", "from", "get", "have", "how",
    "i", "if", "in", "is", "it", "may", "me", "my", "of", "on", "or", "our",
    "please", "should", "tell", "that", "the", "their", "there", "these",
    "they", "this", "to", "us", "want", "we", "what", "when", "where", "which",
    "who", "why", "will", "with", "would", "you", "your", "temple"
  ]);

  const SYNONYM_MAP = {
    pooja: "puja",
    poojas: "puja",
    pujas: "puja",
    prasad: "prasadam",
    prasadham: "prasadam",
    aaradhana: "aradhana",
    ayush: "aayush",
    shradh: "shraddham",
    shraddha: "shraddham",
    sradh: "shraddham",
    tarpanam: "shraddham",
    thithi: "shraddham",
    tithi: "shraddham",
    mundan: "tonsure",
    pujari: "priest",
    purohit: "priest",
    archna: "archana",
    kalyana: "kalyanam",
    venkateswara: "srinivasa",
    balaji: "srinivasa",
    muhurat: "auspicious",
    muhurtham: "auspicious",
    havan: "homam",
    homa: "homam",
    canteen: "cafeteria",
    meals: "prasadam",
    funeral: "last",
    cremation: "last",
    doctor: "medical",
    healthcare: "medical",
    checkup: "medical",
    seva: "volunteer",
    classes: "educational",
    balavihar: "educational",
    venue: "facilities",
    hall: "facilities",
    book: "rent",
    booking: "rent",
    reserve: "rent",
    pradakshinam: "pradakshinas",
    pradakshina: "pradakshinas"
  };

  const GREETING_WORDS = new Set([
    "hi", "hello", "hey", "namaste", "namaskaram", "vanakkam", "help", "menu", "topics", "start"
  ]);

  const POPULAR_FAQ_IDS = [1, 16, 14, 11, 22, 27];

  const state = {
    meta: {
      title: "Temple Devotee FAQ Assistant",
      subtitle: "Quick answers for darshan, pujas, priest services, facilities, and more",
      contactPhone: "703-594-1219",
      contactEmail: "facilities@svlotustemple.org"
    },
    faqs: [],
    indexedFaqs: [],
    categories: [],
    isOpen: false,
    isInline: false,
    activeSuggestionIndex: -1,
    currentSuggestions: []
  };

  const dom = {};

  function normalizeText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/['’`]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function stemToken(token) {
    if (SYNONYM_MAP[token]) return SYNONYM_MAP[token];
    if (token.length > 4 && token.endsWith("ies")) return token.slice(0, -3) + "y";
    if (token.length > 4 && token.endsWith("ing")) return token.slice(0, -3);
    if (token.length > 4 && token.endsWith("ed")) return token.slice(0, -2);
    if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
      const singular = token.slice(0, -1);
      return SYNONYM_MAP[singular] || singular;
    }
    return token;
  }

  function tokenize(text, keepStopwords) {
    const norm = normalizeText(text);
    if (!norm) return [];
    return norm
      .split(/\s+/)
      .filter(function (tok) {
        if (!tok) return false;
        if (!keepStopwords && STOPWORDS.has(tok)) return false;
        return tok.length >= 2 || /^\d+$/.test(tok);
      })
      .map(stemToken);
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    const alen = a.length;
    const blen = b.length;
    if (alen === 0) return blen;
    if (blen === 0) return alen;
    if (Math.abs(alen - blen) > 2) return 99;

    const prev = new Array(blen + 1);
    const curr = new Array(blen + 1);
    for (let j = 0; j <= blen; j++) prev[j] = j;

    for (let i = 1; i <= alen; i++) {
      curr[0] = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= blen; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
        curr[j] = Math.min(
          prev[j] + 1,
          curr[j - 1] + 1,
          prev[j - 1] + cost
        );
      }
      for (let j = 0; j <= blen; j++) prev[j] = curr[j];
    }
    return prev[blen];
  }

  function tokenSimilarity(queryTok, targetTok) {
    if (queryTok === targetTok) return 1.0;

    if (queryTok.length >= 3 && targetTok.startsWith(queryTok)) {
      return 0.88;
    }
    if (targetTok.length >= 3 && queryTok.startsWith(targetTok)) {
      return 0.82;
    }

    const maxLen = Math.max(queryTok.length, targetTok.length);
    if (maxLen < 4) return 0;

    const dist = levenshtein(queryTok, targetTok);
    if (dist === 1 && maxLen >= 4) return 0.78;
    if (dist === 2 && maxLen >= 6) return 0.64;
    return 0;
  }

  function bestTokenMatch(queryTok, targetTokens) {
    let best = 0;
    for (let i = 0; i < targetTokens.length; i++) {
      const sim = tokenSimilarity(queryTok, targetTokens[i]);
      if (sim > best) best = sim;
      if (best === 1.0) break;
    }
    return best;
  }

  function indexFaqs(faqs) {
    const categoryOrder = [];
    const seenCategories = new Set();

    state.indexedFaqs = faqs.map(function (faq) {
      if (!seenCategories.has(faq.category)) {
        seenCategories.add(faq.category);
        categoryOrder.push(faq.category);
      }

      const keywordsText = Array.isArray(faq.keywords) ? faq.keywords.join(" ") : "";
      const normKeywords = Array.isArray(faq.keywords)
        ? faq.keywords.map(normalizeText).filter(Boolean)
        : [];

      return {
        faq: faq,
        normQuestion: normalizeText(faq.question),
        normCategory: normalizeText(faq.category),
        normKeywords: normKeywords,
        qTokens: tokenize(faq.question, false),
        kTokens: tokenize(keywordsText, false),
        cTokens: tokenize(faq.category, false),
        aTokens: tokenize(faq.answer, false)
      };
    });

    state.categories = categoryOrder;
  }

  function searchFaqs(rawQuery, limit) {
    const maxResults = limit || 5;
    const normQuery = normalizeText(rawQuery);
    if (!normQuery) return [];

    let queryTokens = tokenize(rawQuery, false);
    if (queryTokens.length === 0) {
      queryTokens = tokenize(rawQuery, true);
    }
    if (queryTokens.length === 0) return [];

    const results = [];

    for (let i = 0; i < state.indexedFaqs.length; i++) {
      const entry = state.indexedFaqs[i];
      let score = 0;
      let matchedTokens = 0;

      // Exact or strong phrase bonus
      if (entry.normQuestion === normQuery) {
        score += 25;
      } else if (normQuery.length >= 4 && entry.normQuestion.includes(normQuery)) {
        score += 10;
      }

      for (let k = 0; k < entry.normKeywords.length; k++) {
        const kw = entry.normKeywords[k];
        if (kw.length >= 3 && (normQuery === kw || normQuery.includes(kw))) {
          score += kw.includes(" ") ? 7.5 : 4.2;
        }
      }

      // Per-token fuzzy scoring across fields
      for (let t = 0; t < queryTokens.length; t++) {
        const qt = queryTokens[t];
        const qSim = bestTokenMatch(qt, entry.qTokens);
        const kSim = bestTokenMatch(qt, entry.kTokens);
        const cSim = bestTokenMatch(qt, entry.cTokens);
        const aSim = bestTokenMatch(qt, entry.aTokens);

        const fieldScore = Math.max(
          qSim * 4.5,
          kSim * 4.0,
          cSim * 2.2,
          aSim * 1.4
        );

        if (fieldScore > 0) {
          score += fieldScore;
          matchedTokens += 1;
        }
      }

      if (score <= 0) continue;

      const coverage = matchedTokens / queryTokens.length;
      const finalScore = score * (0.65 + 0.35 * coverage);

      if (finalScore >= 2.2) {
        results.push({
          faq: entry.faq,
          score: finalScore,
          coverage: coverage
        });
      }
    }

    results.sort(function (a, b) {
      return b.score - a.score;
    });

    return results.slice(0, maxResults);
  }

  function isGreeting(rawQuery) {
    const norm = normalizeText(rawQuery);
    if (!norm) return false;
    const parts = norm.split(/\s+/);
    if (parts.length > 3) return false;
    return parts.every(function (word) {
      return GREETING_WORDS.has(word) || word === "there" || word === "please";
    });
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatAnswerHtml(text) {
    let safe = escapeHtml(text);
    // Linkify email addresses
    safe = safe.replace(
      /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g,
      '<a href="mailto:$1">$1</a>'
    );
    // Linkify US phone numbers like 703-594-1219
    safe = safe.replace(
      /\b(\d{3}-\d{3}-\d{4})\b/g,
      '<a href="tel:$1">$1</a>'
    );
    return safe;
  }

  function scrollMessagesToBottom() {
    dom.messages.scrollTop = dom.messages.scrollHeight;
  }

  function appendUserMessage(text) {
    const row = document.createElement("div");
    row.className = "msg-row user";
    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.textContent = text;
    row.appendChild(bubble);
    dom.messages.appendChild(row);
    scrollMessagesToBottom();
  }

  function appendBotMessage(options) {
    const row = document.createElement("div");
    row.className = "msg-row bot";

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";

    if (options.category) {
      const tag = document.createElement("span");
      tag.className = "msg-category-tag";
      tag.textContent = options.category;
      bubble.appendChild(tag);
    }

    if (options.title) {
      const titleEl = document.createElement("p");
      titleEl.className = "msg-matched-q";
      titleEl.textContent = options.title;
      bubble.appendChild(titleEl);
    }

    if (options.html) {
      const bodyEl = document.createElement("p");
      bodyEl.className = "msg-answer";
      bodyEl.innerHTML = options.html;
      bubble.appendChild(bodyEl);
    } else if (options.text) {
      const bodyEl = document.createElement("p");
      bodyEl.className = "msg-answer";
      bodyEl.innerHTML = formatAnswerHtml(options.text);
      bubble.appendChild(bodyEl);
    }

    row.appendChild(bubble);

    if (Array.isArray(options.chips) && options.chips.length > 0) {
      const chipWrap = document.createElement("div");
      chipWrap.className = "quick-replies" + (options.verticalChips ? " vertical" : "");

      options.chips.forEach(function (chip) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip-btn" + (chip.secondary ? " secondary" : "");
        btn.textContent = chip.label;
        btn.addEventListener("click", function () {
          chip.onClick();
        });
        chipWrap.appendChild(btn);
      });

      row.appendChild(chipWrap);
    }

    dom.messages.appendChild(row);
    scrollMessagesToBottom();
  }

  function getCategoryChips() {
    return state.categories.map(function (cat) {
      return {
        label: cat,
        onClick: function () {
          showCategoryQuestions(cat);
        }
      };
    });
  }

  function showWelcomeMessage() {
    dom.messages.innerHTML = "";

    const popularFaqs = POPULAR_FAQ_IDS
      .map(function (id) {
        return state.faqs.find(function (f) { return f.id === id; });
      })
      .filter(Boolean);

    appendBotMessage({
      text: "Namaste! I can help answer common questions about darshan, pujas, priest services, prasadam, facilities, and community programs. Type a question below or pick a topic:",
      chips: getCategoryChips()
    });

    if (popularFaqs.length > 0) {
      appendBotMessage({
        title: "Popular Questions",
        verticalChips: true,
        chips: popularFaqs.slice(0, 4).map(function (faq) {
          return {
            label: faq.question,
            onClick: function () {
              selectFaq(faq);
            }
          };
        })
      });
    }
  }

  function showAllTopicsPrompt() {
    appendBotMessage({
      text: "Here are all FAQ topics. Tap any category to see its questions:",
      chips: getCategoryChips()
    });
  }

  function showCategoryQuestions(category) {
    appendUserMessage(category);
    const items = state.faqs.filter(function (f) {
      return f.category === category;
    });

    const chips = items.map(function (faq) {
      return {
        label: faq.question,
        onClick: function () {
          selectFaq(faq);
        }
      };
    });

    chips.push({
      label: "← All topics",
      secondary: true,
      onClick: showAllTopicsPrompt
    });

    appendBotMessage({
      category: category,
      text: "Select a question below:",
      verticalChips: true,
      chips: chips
    });
  }

  function getRelatedFaqs(currentFaq, searchMatches) {
    const related = [];
    const seen = new Set([currentFaq.id]);

    if (Array.isArray(searchMatches)) {
      for (let i = 0; i < searchMatches.length; i++) {
        const candidate = searchMatches[i].faq;
        if (!seen.has(candidate.id) && searchMatches[i].score >= 3.2) {
          seen.add(candidate.id);
          related.push(candidate);
        }
        if (related.length >= 2) break;
      }
    }

    if (related.length < 2) {
      for (let i = 0; i < state.faqs.length; i++) {
        const candidate = state.faqs[i];
        if (!seen.has(candidate.id) && candidate.category === currentFaq.category) {
          seen.add(candidate.id);
          related.push(candidate);
        }
        if (related.length >= 2) break;
      }
    }

    return related;
  }

  function selectFaq(faq, userEchoText, searchMatches) {
    appendUserMessage(userEchoText || faq.question);

    const related = getRelatedFaqs(faq, searchMatches);
    const chips = related.map(function (item) {
      return {
        label: item.question,
        onClick: function () {
          selectFaq(item);
        }
      };
    });

    chips.push({
      label: "Browse all topics",
      secondary: true,
      onClick: showAllTopicsPrompt
    });

    appendBotMessage({
      category: faq.category,
      title: faq.question,
      text: faq.answer,
      verticalChips: true,
      chips: chips
    });
  }

  function handleQuery(rawQuery) {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;

    hideSuggestions();

    if (isGreeting(trimmed)) {
      appendUserMessage(trimmed);
      appendBotMessage({
        text: "Namaste! Type any question in your own words, or choose a topic below:",
        chips: getCategoryChips()
      });
      return;
    }

    const matches = searchFaqs(trimmed, 4);

    if (matches.length === 0) {
      appendUserMessage(trimmed);
      const contactLine =
        "I could not find an exact match for that question. For direct assistance, please contact the Temple office at " +
        state.meta.contactPhone +
        " or " +
        state.meta.contactEmail +
        ", or browse by topic below:";
      appendBotMessage({
        text: contactLine,
        chips: getCategoryChips()
      });
      return;
    }

    const top = matches[0];
    const second = matches[1];
    const isClearWinner =
      top.score >= 5.2 ||
      (top.score >= 3.6 && (!second || top.score >= second.score * 1.28));

    if (isClearWinner) {
      selectFaq(top.faq, trimmed, matches);
    } else {
      appendUserMessage(trimmed);
      const chips = matches.slice(0, 3).map(function (m) {
        return {
          label: m.faq.question,
          onClick: function () {
            selectFaq(m.faq);
          }
        };
      });
      chips.push({
        label: "Browse all topics",
        secondary: true,
        onClick: showAllTopicsPrompt
      });

      appendBotMessage({
        text: "I found a few related questions. Which one were you looking for?",
        verticalChips: true,
        chips: chips
      });
    }
  }

  function renderSuggestions(query) {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      hideSuggestions();
      return;
    }

    const matches = searchFaqs(trimmed, 4);
    if (matches.length === 0) {
      hideSuggestions();
      return;
    }

    state.currentSuggestions = matches.map(function (m) {
      return m.faq;
    });
    state.activeSuggestionIndex = -1;

    dom.suggestions.innerHTML = "";
    state.currentSuggestions.forEach(function (faq, idx) {
      const li = document.createElement("li");
      li.className = "faq-suggestion-item";
      li.setAttribute("role", "option");
      li.setAttribute("data-index", String(idx));

      const catSpan = document.createElement("span");
      catSpan.className = "suggestion-cat";
      catSpan.textContent = faq.category;

      const qSpan = document.createElement("span");
      qSpan.textContent = faq.question;

      li.appendChild(catSpan);
      li.appendChild(qSpan);

      li.addEventListener("mousedown", function (e) {
        e.preventDefault();
        dom.input.value = "";
        hideSuggestions();
        selectFaq(faq);
      });

      dom.suggestions.appendChild(li);
    });

    dom.suggestions.hidden = false;
  }

  function hideSuggestions() {
    dom.suggestions.hidden = true;
    dom.suggestions.innerHTML = "";
    state.currentSuggestions = [];
    state.activeSuggestionIndex = -1;
  }

  function highlightSuggestion(index) {
    const items = dom.suggestions.querySelectorAll(".faq-suggestion-item");
    items.forEach(function (el, i) {
      el.classList.toggle("active", i === index);
    });
  }

  function openWidget() {
    state.isOpen = true;
    dom.panel.setAttribute("aria-hidden", "false");
    dom.launcher.setAttribute("aria-expanded", "true");
    if (!state.isInline) {
      dom.launcher.style.display = "none";
    }
    setTimeout(function () {
      dom.input.focus();
      scrollMessagesToBottom();
    }, 50);
  }

  function closeWidget() {
    if (state.isInline) return;
    state.isOpen = false;
    dom.panel.setAttribute("aria-hidden", "true");
    dom.launcher.setAttribute("aria-expanded", "false");
    dom.launcher.style.display = "inline-flex";
    hideSuggestions();
  }

  function renderTopicDirectory() {
    if (!dom.topicCards) return;
    dom.topicCards.innerHTML = "";

    state.categories.forEach(function (category) {
      const items = state.faqs.filter(function (f) {
        return f.category === category;
      });

      const card = document.createElement("article");
      card.className = "topic-card";

      const header = document.createElement("div");
      header.className = "topic-card-header";

      const title = document.createElement("h3");
      title.textContent = category;

      const badge = document.createElement("span");
      badge.className = "topic-count";
      badge.textContent = items.length + (items.length === 1 ? " FAQ" : " FAQs");

      header.appendChild(title);
      header.appendChild(badge);
      card.appendChild(header);

      const list = document.createElement("ul");
      list.className = "topic-card-questions";

      items.slice(0, 3).forEach(function (faq) {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "topic-question-link";
        btn.textContent = faq.question;
        btn.addEventListener("click", function () {
          openWidget();
          selectFaq(faq);
        });
        li.appendChild(btn);
        list.appendChild(li);
      });

      card.appendChild(list);

      if (items.length > 3) {
        const moreBtn = document.createElement("button");
        moreBtn.type = "button";
        moreBtn.className = "topic-more-btn";
        moreBtn.textContent = "See all " + items.length + " in chat →";
        moreBtn.addEventListener("click", function () {
          openWidget();
          showCategoryQuestions(category);
        });
        card.appendChild(moreBtn);
      }

      dom.topicCards.appendChild(card);
    });
  }

  function bindEvents() {
    dom.launcher.addEventListener("click", openWidget);
    dom.closeBtn.addEventListener("click", closeWidget);

    if (dom.heroOpenChat) {
      dom.heroOpenChat.addEventListener("click", openWidget);
    }

    dom.topicsBtn.addEventListener("click", function () {
      showAllTopicsPrompt();
    });

    dom.resetBtn.addEventListener("click", function () {
      showWelcomeMessage();
      dom.input.value = "";
      hideSuggestions();
    });

    dom.form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (
        state.activeSuggestionIndex >= 0 &&
        state.currentSuggestions[state.activeSuggestionIndex]
      ) {
        const chosen = state.currentSuggestions[state.activeSuggestionIndex];
        dom.input.value = "";
        hideSuggestions();
        selectFaq(chosen);
        return;
      }
      const query = dom.input.value;
      dom.input.value = "";
      handleQuery(query);
    });

    dom.input.addEventListener("input", function () {
      renderSuggestions(dom.input.value);
    });

    dom.input.addEventListener("keydown", function (e) {
      if (dom.suggestions.hidden || state.currentSuggestions.length === 0) {
        if (e.key === "Escape" && !state.isInline) {
          closeWidget();
        }
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.activeSuggestionIndex =
          (state.activeSuggestionIndex + 1) % state.currentSuggestions.length;
        highlightSuggestion(state.activeSuggestionIndex);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.activeSuggestionIndex =
          (state.activeSuggestionIndex - 1 + state.currentSuggestions.length) %
          state.currentSuggestions.length;
        highlightSuggestion(state.activeSuggestionIndex);
      } else if (e.key === "Escape") {
        hideSuggestions();
      }
    });

    document.addEventListener("click", function (e) {
      if (!dom.suggestions.hidden && !dom.form.contains(e.target) && !dom.suggestions.contains(e.target)) {
        hideSuggestions();
      }
    });
  }

  async function init() {
    dom.panel = document.getElementById("faq-panel");
    dom.launcher = document.getElementById("faq-launcher");
    dom.closeBtn = document.getElementById("faq-close-btn");
    dom.topicsBtn = document.getElementById("faq-topics-btn");
    dom.resetBtn = document.getElementById("faq-reset-btn");
    dom.messages = document.getElementById("faq-messages");
    dom.form = document.getElementById("faq-form");
    dom.input = document.getElementById("faq-input");
    dom.suggestions = document.getElementById("faq-suggestions");
    dom.statusText = document.getElementById("faq-status-text");
    dom.topicCards = document.getElementById("topic-cards");
    dom.heroOpenChat = document.getElementById("hero-open-chat");
    dom.pageTitle = document.getElementById("page-title");
    dom.pageSubtitle = document.getElementById("page-subtitle");

    const params = new URLSearchParams(window.location.search);
    state.isInline = params.get("mode") === "inline";
    if (state.isInline) {
      document.body.classList.add("embed-inline");
    }

    bindEvents();

    const requestedData = params.get("data");
    const jsonUrl =
      requestedData && /^[a-zA-Z0-9_-]+\.json$/.test(requestedData)
        ? "./" + requestedData
        : "./faqs.json";

    try {
      const response = await fetch(jsonUrl, { cache: "no-cache" });
      if (!response.ok) {
        throw new Error("HTTP " + response.status);
      }
      const data = await response.json();
      if (data.meta) {
        state.meta = Object.assign({}, state.meta, data.meta);
      }
      state.faqs = Array.isArray(data.faqs) ? data.faqs : [];
      indexFaqs(state.faqs);

      if (dom.pageTitle && state.meta.title) {
        dom.pageTitle.textContent = state.meta.title;
      }
      if (dom.pageSubtitle && state.meta.subtitle) {
        dom.pageSubtitle.textContent = state.meta.subtitle;
      }
      if (dom.statusText) {
        dom.statusText.textContent = state.faqs.length + " FAQs ready • Instant search";
      }

      renderTopicDirectory();
      showWelcomeMessage();

      if (state.isInline || window.innerWidth >= 900) {
        openWidget();
      }
    } catch (err) {
      openWidget();
      appendBotMessage({
        title: "Could not load faqs.json",
        text:
          "Make sure this page is served over HTTP (e.g., GitHub Pages, Cloudflare Pages, Firebase Hosting, or a local web server like 'python -m http.server') rather than opened directly via file://. Error: " +
          err.message
      });
    }
  }

  // Expose search helper for optional testing or custom integrations
  window.TempleFaqWidget = {
    search: searchFaqs,
    open: openWidget,
    close: closeWidget
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
