/**
 * ============================================================================
 * PaperMind AI — Main Application JavaScript (Phase 2: API Integration)
 *
 * Modular structure:
 *   0. App State (shared paper context)
 *   1. SPA Navigation Controller
 *   2. Navbar Scroll Effects
 *   3. Mobile Menu Toggle
 *   4. Scroll Animations (Intersection Observer)
 *   5. Session Manager (auth status, navbar greeting)
 *   6. Drag & Drop Upload + Real API Upload
 *   7. Dashboard Populator (fills UI from API data)
 *   8. Tab Switching
 *   9. Accordion Functionality
 *  10. Chat Interface (real RAG chat via /api/chat)
 *  11. Terminology Search Filter
 *  12. Quiz Interactions
 *  13. Voice Player (Placeholder)
 *  14. Chart.js Analytics (Placeholder)
 *  15. Smooth Scrolling
 *  16. Button Interactions (real API: viva, projects, etc.)
 *  17. Initialization
 * ============================================================================
 */

(function () {
  'use strict';

  /* ==========================================================================
     0. APP STATE
     Shared state for the current paper context.
     ========================================================================== */
  const AppState = {
    paperId: null,
    paperTitle: '',
    userName: ''
  };


  /* ==========================================================================
     1. SPA NAVIGATION CONTROLLER
     ========================================================================== */
  const NavigationController = {
    pages: document.querySelectorAll('.page'),
    navLinks: document.querySelectorAll('[data-page]'),
    currentPage: 'home',

    init() {
      this.navLinks.forEach(link => {
        link.addEventListener('click', (e) => {
          e.preventDefault();
          const targetPage = link.getAttribute('data-page');
          if (targetPage) this.navigateTo(targetPage);
        });
      });

      document.querySelectorAll('[data-scroll]').forEach(link => {
        link.addEventListener('click', (e) => {
          e.preventDefault();
          const targetId = link.getAttribute('data-scroll');
          if (this.currentPage !== 'home') this.navigateTo('home');
          setTimeout(() => {
            const section = document.getElementById(targetId);
            if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 100);
        });
      });
    },

    navigateTo(pageId) {
      MobileMenu.close();
      this.pages.forEach(page => page.classList.remove('active'));
      const targetPage = document.getElementById(`page-${pageId}`);
      if (targetPage) {
        targetPage.classList.add('active');
        this.currentPage = pageId;
      }
      this._updateActiveLink(pageId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      ScrollAnimations.observe();
      if (pageId === 'dashboard') AnalyticsCharts.init();
    },

    _updateActiveLink(pageId) {
      const navMenu = document.getElementById('nav-links');
      if (!navMenu) return;
      navMenu.querySelectorAll('a').forEach(a => {
        a.classList.remove('active');
        if (a.getAttribute('data-page') === pageId) a.classList.add('active');
      });
    }
  };


  /* ==========================================================================
     2. NAVBAR SCROLL EFFECTS
     ========================================================================== */
  const NavbarScrollEffect = {
    navbar: document.getElementById('navbar'),
    scrollThreshold: 20,

    init() {
      if (!this.navbar) return;
      window.addEventListener('scroll', () => this._onScroll(), { passive: true });
    },

    _onScroll() {
      if (window.scrollY > this.scrollThreshold) {
        this.navbar.classList.add('scrolled');
      } else {
        this.navbar.classList.remove('scrolled');
      }
    }
  };


  /* ==========================================================================
     3. MOBILE MENU TOGGLE
     ========================================================================== */
  const MobileMenu = {
    toggle: document.getElementById('nav-toggle'),
    menu: document.getElementById('nav-links'),
    isOpen: false,

    init() {
      if (!this.toggle || !this.menu) return;
      this.toggle.addEventListener('click', () => this._toggle());
    },

    _toggle() {
      this.isOpen = !this.isOpen;
      this.toggle.classList.toggle('open', this.isOpen);
      this.menu.classList.toggle('open', this.isOpen);
      this.toggle.setAttribute('aria-expanded', this.isOpen.toString());
    },

    close() {
      this.isOpen = false;
      if (this.toggle) this.toggle.classList.remove('open');
      if (this.menu) this.menu.classList.remove('open');
      if (this.toggle) this.toggle.setAttribute('aria-expanded', 'false');
    }
  };


  /* ==========================================================================
     4. SCROLL ANIMATIONS (Intersection Observer)
     ========================================================================== */
  const ScrollAnimations = {
    observer: null,

    init() {
      this.observer = new IntersectionObserver(
        (entries) => {
          entries.forEach(entry => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
              this.observer.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.1, rootMargin: '0px 0px -40px 0px' }
      );
      this.observe();
    },

    observe() {
      document.querySelectorAll('.fade-in:not(.visible)').forEach(el => {
        this.observer.observe(el);
      });
    }
  };


  /* ==========================================================================
     5. SESSION MANAGER
     Checks login status on load, updates navbar with username.
     ========================================================================== */
  const SessionManager = {
    authContainer: document.querySelector('.navbar__auth'),

    init() {
      this._checkStatus();
      this._setupSignupLink();
    },

    async _checkStatus() {
      try {
        const res = await fetch('/api/auth/status');
        const data = await res.json();
        if (data.logged_in && data.user) {
          AppState.userName = data.user.name;
          this._showUserGreeting(data.user.name);
        }
      } catch (e) {
        // silently ignore
      }
    },

    _showUserGreeting(name) {
      if (!this.authContainer) return;
      this.authContainer.innerHTML = `
        <span style="font-size:var(--text-sm);font-weight:500;color:var(--color-text-secondary);">
          Welcome, <strong style="color:var(--color-brand);">${this._escapeHTML(name)}</strong>
        </span>
        <button class="btn btn--ghost" id="nav-logout-btn">Log out</button>
      `;
      const logoutBtn = document.getElementById('nav-logout-btn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', () => this._logout());
      }
    },

    async _logout() {
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
        window.location.reload();
      } catch (e) {
        window.location.reload();
      }
    },

    _setupSignupLink() {
      const signupLink = document.getElementById('login-signup-link');
      if (signupLink) {
        signupLink.addEventListener('click', (e) => {
          e.preventDefault();
          this._toggleSignupMode();
        });
      }
    },

    _toggleSignupMode() {
      const form = document.getElementById('login-form');
      const submitBtn = document.getElementById('login-submit-btn');
      const subtitle = document.querySelector('.login-card__subtitle');
      const signupLink = document.getElementById('login-signup-link');
      if (!form) return;

      const hasNameField = document.getElementById('login-name');
      if (hasNameField) {
        // Switch back to login mode
        hasNameField.closest('.form-group').remove();
        if (submitBtn) submitBtn.textContent = 'Log In';
        if (subtitle) subtitle.textContent = 'Sign in to access your research workspace';
        if (signupLink) signupLink.textContent = 'Sign up for free';
        form.dataset.mode = 'login';
      } else {
        // Switch to signup mode — add name field dynamically
        const nameGroup = document.createElement('div');
        nameGroup.className = 'form-group';
        nameGroup.innerHTML = `
          <label for="login-name">Full Name</label>
          <input type="text" class="form-input" id="login-name" placeholder="Your full name" required />
        `;
        form.insertBefore(nameGroup, form.firstChild);
        if (submitBtn) submitBtn.textContent = 'Create Account';
        if (subtitle) subtitle.textContent = 'Create your free account';
        if (signupLink) signupLink.textContent = 'Already have an account? Log in';
        form.dataset.mode = 'signup';
      }
    },

    _escapeHTML(str) {
      const d = document.createElement('div');
      d.textContent = str;
      return d.innerHTML;
    }
  };


  /* ==========================================================================
     6. DRAG & DROP UPLOAD + REAL API UPLOAD
     ========================================================================== */
  const UploadHandler = {
    zone: document.getElementById('upload-zone'),
    fileInput: document.getElementById('file-input'),
    browseBtn: document.getElementById('upload-browse-btn'),
    analyzeBtn: document.getElementById('upload-analyze-btn'),
    selectedFile: null,

    init() {
      if (!this.zone || !this.fileInput) return;

      this.browseBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.fileInput.click();
      });

      this.zone.addEventListener('click', () => this.fileInput.click());

      this.fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) this._handleFile(e.target.files[0]);
      });

      // Drag & Drop
      this.zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        this.zone.classList.add('dragover');
      });
      this.zone.addEventListener('dragleave', () => this.zone.classList.remove('dragover'));
      this.zone.addEventListener('drop', (e) => {
        e.preventDefault();
        this.zone.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) this._handleFile(e.dataTransfer.files[0]);
      });

      this.analyzeBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._analyzeFile();
      });
    },

    _handleFile(file) {
      if (!file.name.match(/\.pdf$/i)) {
        alert('Please upload a PDF file.');
        return;
      }

      this.selectedFile = file;
      const title = this.zone.querySelector('.upload-zone__title');
      const subtitle = this.zone.querySelector('.upload-zone__subtitle');

      if (title) title.textContent = `📎 ${file.name}`;
      if (subtitle) subtitle.textContent = `${(file.size / 1024).toFixed(1)} KB — Ready to analyze`;

      this.zone.style.borderColor = 'var(--color-accent-green)';
      this.zone.style.background = 'rgba(16, 185, 129, 0.04)';
    },

    /**
     * Upload the file to /api/upload and populate the entire dashboard
     * with real AI-generated data from the backend.
     */
    async _analyzeFile() {
      if (!this.selectedFile) {
        alert('Please upload a PDF file first.');
        return;
      }

      const btn = this.analyzeBtn;
      const originalText = btn.textContent;
      btn.textContent = '🔄 Uploading & Analyzing...';
      btn.disabled = true;

      try {
        const formData = new FormData();
        formData.append('file', this.selectedFile);

        const res = await fetch('/api/upload', {
          method: 'POST',
          body: formData
        });

        const data = await res.json();

        if (data.status === 'success') {
          AppState.paperId = data.paper_id;
          AppState.paperTitle = data.metadata?.title || 'Uploaded Paper';

          // Populate all dashboard sections with real data
          DashboardPopulator.populate(data);

          btn.textContent = '✅ Analysis Complete!';
          setTimeout(() => {
            btn.textContent = originalText;
            btn.disabled = false;
          }, 2500);
        } else {
          alert(data.message || 'Upload failed. Please try again.');
          btn.textContent = originalText;
          btn.disabled = false;
        }
      } catch (err) {
        console.error('Upload error:', err);
        alert('Network error. Make sure the server is running.');
        btn.textContent = originalText;
        btn.disabled = false;
      }
    }
  };


  /* ==========================================================================
     7. DASHBOARD POPULATOR
     Fills all dashboard UI sections from the API upload response.
     ========================================================================== */
  const DashboardPopulator = {
    /**
     * Populate all dashboard sections from the upload API response.
     * @param {object} data — The full response from /api/upload
     */
    populate(data) {
      this._populateOverview(data.metadata);
      this._populateSummaries(data.summaries);
      this._populateInsights(data.insights);
      this._populateGaps(data.research_gaps);
      this._populateTerminology(data.terminology);
    },

    _populateOverview(meta) {
      if (!meta) return;
      const map = {
        'overview-title': meta.title || 'Uploaded Research Paper',
        'overview-authors': meta.authors || '—',
        'overview-year': meta.year || '—',
        'overview-domain': meta.domain || '—',
        'overview-pages': meta.pages || '—'
      };
      Object.entries(map).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
      });
    },

    _populateSummaries(summaries) {
      if (!summaries) return;
      const panels = {
        'panel-quick': summaries.quick,
        'panel-student': summaries.student,
        'panel-technical': summaries.technical
      };
      Object.entries(panels).forEach(([id, text]) => {
        const panel = document.getElementById(id);
        if (panel && text) {
          const inner = panel.querySelector('.summary-text');
          if (inner) inner.textContent = text;
        }
      });
    },

    _populateInsights(insights) {
      if (!insights || typeof insights !== 'object') return;
      const grid = document.querySelector('#insights-section .insights-grid');
      if (!grid) return;

      const iconMap = ['🎯', '⚙️', '📦', '📈', '✅'];
      const labelMap = ['Problem Statement', 'Methodology', 'Dataset Used', 'Results', 'Conclusion'];
      const keyMap = ['problem_statement', 'methodology', 'dataset', 'results', 'conclusion'];

      grid.innerHTML = keyMap.map((key, i) => `
        <div class="insight-card">
          <div class="insight-card__icon">${iconMap[i]}</div>
          <div class="insight-card__label">${labelMap[i]}</div>
          <p class="insight-card__text">${this._esc(insights[key] || 'Not available')}</p>
        </div>
      `).join('');
    },

    _populateGaps(gaps) {
      if (!gaps || typeof gaps !== 'object') return;
      const container = document.querySelector('#gap-section .gap-list');
      if (!container) return;

      const items = [
        { icon: '⚠️', color: 'rgba(244,63,94,0.1)', title: 'Limitations', key: 'limitations' },
        { icon: '🔮', color: 'rgba(99,102,241,0.1)', title: 'Future Scope', key: 'future_scope' },
        { icon: '💡', color: 'rgba(16,185,129,0.1)', title: 'Improvement Opportunities', key: 'improvements' }
      ];

      container.innerHTML = items.map(item => `
        <div class="gap-item">
          <div class="gap-item__icon" style="background:${item.color};">${item.icon}</div>
          <div class="gap-item__content">
            <h4>${item.title}</h4>
            <p>${this._esc(gaps[item.key] || 'Not available')}</p>
          </div>
        </div>
      `).join('');
    },

    _populateTerminology(terms) {
      if (!Array.isArray(terms) || terms.length === 0) return;
      const container = document.getElementById('terms-list');
      if (!container) return;

      container.innerHTML = terms.map(t => `
        <div class="term-chip" data-term="${this._esc(t.term || '')}"
             title="${this._esc(t.simple || '')}">
          <span class="term-chip__dot" aria-hidden="true"></span>
          ${this._esc(t.term || '')}
        </div>
      `).join('');

      // Re-initialize click-to-show-definition behavior
      container.querySelectorAll('.term-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const term = terms.find(t => t.term === chip.getAttribute('data-term'));
          if (term) {
            alert(`📖 ${term.term}\n\nSimple: ${term.simple}\n\nAdvanced: ${term.advanced}`);
          }
        });
      });

      // Re-bind search filter
      TerminologySearch.init();
    },

    _esc(str) {
      const d = document.createElement('div');
      d.textContent = str || '';
      return d.innerHTML;
    }
  };


  /* ==========================================================================
     8. TAB SWITCHING
     ========================================================================== */
  const TabController = {
    init() {
      document.querySelectorAll('.tabs').forEach(tabContainer => {
        const tabs = tabContainer.querySelectorAll('.tabs__tab');
        const parentCard = tabContainer.closest('.glass-card');
        tabs.forEach(tab => {
          tab.addEventListener('click', () => {
            const targetPanel = tab.getAttribute('data-tab');
            tabs.forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
            tab.classList.add('active');
            tab.setAttribute('aria-selected', 'true');
            if (parentCard) {
              parentCard.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
              const panel = document.getElementById(`panel-${targetPanel}`);
              if (panel) panel.classList.add('active');
            }
          });
        });
      });
    }
  };


  /* ==========================================================================
     9. ACCORDION FUNCTIONALITY
     ========================================================================== */
  const AccordionController = {
    init() {
      document.querySelectorAll('.accordion__header').forEach(header => {
        header.addEventListener('click', () => {
          const item = header.closest('.accordion__item');
          if (!item) return;
          const isOpen = item.classList.contains('open');
          const accordion = item.closest('.accordion');
          if (accordion) {
            accordion.querySelectorAll('.accordion__item').forEach(i => {
              i.classList.remove('open');
              const h = i.querySelector('.accordion__header');
              if (h) h.setAttribute('aria-expanded', 'false');
            });
          }
          if (!isOpen) {
            item.classList.add('open');
            header.setAttribute('aria-expanded', 'true');
          }
        });
        header.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); header.click(); }
        });
      });
    }
  };


  /* ==========================================================================
     10. CHAT INTERFACE — Real RAG Chat via /api/chat
     ========================================================================== */
  const ChatInterface = {
    messagesContainer: document.getElementById('chat-messages'),
    input: document.getElementById('chat-input'),
    sendBtn: document.getElementById('chat-send-btn'),

    init() {
      if (!this.input || !this.sendBtn) return;
      this.sendBtn.addEventListener('click', () => this._sendMessage());
      this.input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          this._sendMessage();
        }
      });
    },

    /**
     * Send user message to /api/chat and display the AI response.
     */
    async _sendMessage() {
      const text = this.input.value.trim();
      if (!text) return;

      this._addMessage(text, 'user');
      this.input.value = '';

      // Show typing indicator
      const typingId = this._showTyping();

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paper_id: AppState.paperId,
            message: text
          })
        });

        const data = await res.json();
        this._removeTyping(typingId);

        if (data.status === 'success') {
          this._addMessage(data.ai_response, 'ai');
        } else {
          this._addMessage(data.message || 'Sorry, I encountered an error. Please try again.', 'ai');
        }
      } catch (err) {
        this._removeTyping(typingId);
        this._addMessage('Network error. Please check if the server is running.', 'ai');
      }
    },

    _addMessage(text, sender) {
      const messageDiv = document.createElement('div');
      messageDiv.className = `chat__message chat__message--${sender}`;
      const avatarClass = sender === 'ai' ? 'chat__avatar--ai' : 'chat__avatar--user';
      const avatarLabel = sender === 'ai' ? 'P' : 'U';
      messageDiv.innerHTML = `
        <div class="chat__avatar ${avatarClass}" aria-hidden="true">${avatarLabel}</div>
        <div class="chat__bubble">${this._escapeHTML(text)}</div>
      `;
      this.messagesContainer.appendChild(messageDiv);
      this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
    },

    _showTyping() {
      const id = 'typing-' + Date.now();
      const div = document.createElement('div');
      div.id = id;
      div.className = 'chat__message chat__message--ai';
      div.innerHTML = `
        <div class="chat__avatar chat__avatar--ai" aria-hidden="true">P</div>
        <div class="chat__bubble" style="opacity:0.6;font-style:italic;">Thinking...</div>
      `;
      this.messagesContainer.appendChild(div);
      this.messagesContainer.scrollTop = this.messagesContainer.scrollHeight;
      return id;
    },

    _removeTyping(id) {
      const el = document.getElementById(id);
      if (el) el.remove();
    },

    _escapeHTML(str) {
      const div = document.createElement('div');
      div.textContent = str;
      return div.innerHTML;
    }
  };


  /* ==========================================================================
     11. TERMINOLOGY SEARCH FILTER
     ========================================================================== */
  const TerminologySearch = {
    searchInput: document.getElementById('term-search'),
    termsList: document.getElementById('terms-list'),

    init() {
      if (!this.searchInput || !this.termsList) return;
      this.searchInput.addEventListener('input', () => {
        const query = this.searchInput.value.toLowerCase().trim();
        const chips = this.termsList.querySelectorAll('.term-chip');
        chips.forEach(chip => {
          const term = chip.getAttribute('data-term')?.toLowerCase() || '';
          chip.style.display = term.includes(query) ? '' : 'none';
        });
      });
    }
  };


  /* ==========================================================================
     12. QUIZ INTERACTIONS
     ========================================================================== */
  const QuizController = {
    answered: 0,
    total: 3,

    init() {
      document.querySelectorAll('.quiz-option').forEach(option => {
        option.addEventListener('click', () => {
          const card = option.closest('.quiz-card');
          if (!card || card.classList.contains('answered')) return;
          card.classList.add('answered');
          card.querySelectorAll('.quiz-option').forEach(opt => {
            opt.style.opacity = '0.5';
            opt.style.pointerEvents = 'none';
          });
          option.style.opacity = '1';
          const isCorrect = option.getAttribute('data-correct') === 'true';
          option.style.background = isCorrect ? 'rgba(16, 185, 129, 0.1)' : 'rgba(244, 63, 94, 0.1)';
          const radio = option.querySelector('.quiz-option__radio');
          if (radio) {
            radio.style.borderColor = isCorrect ? 'var(--color-accent-green)' : 'var(--color-accent-rose)';
            radio.style.background = isCorrect ? 'var(--color-accent-green)' : 'var(--color-accent-rose)';
          }
          this.answered++;
          this._updateScore();
        });
      });
    },

    _updateScore() {
      const scoreEl = document.querySelector('.quiz-score__number');
      if (scoreEl) scoreEl.textContent = `${this.answered}/${this.total}`;
    }
  };


  /* ==========================================================================
     13. VOICE PLAYER (Placeholder — Phase 3)
     ========================================================================== */
  const VoicePlayer = {
    playBtn: document.getElementById('voice-play-btn'),
    pauseBtn: document.getElementById('voice-pause-btn'),
    progressFill: document.getElementById('voice-progress-fill'),
    currentTimeEl: document.getElementById('voice-current-time'),
    isPlaying: false,
    progress: 35,
    intervalId: null,

    init() {
      if (!this.playBtn || !this.pauseBtn) return;
      this.playBtn.addEventListener('click', () => this._play());
      this.pauseBtn.addEventListener('click', () => this._pause());
    },

    _play() {
      if (this.isPlaying) return;
      this.isPlaying = true;
      this.intervalId = setInterval(() => {
        this.progress += 0.5;
        if (this.progress >= 100) { this.progress = 0; this._pause(); }
        this._updateProgress();
      }, 200);
    },

    _pause() {
      this.isPlaying = false;
      clearInterval(this.intervalId);
    },

    _updateProgress() {
      if (this.progressFill) this.progressFill.style.width = `${this.progress}%`;
      if (this.currentTimeEl) {
        const totalSeconds = Math.floor((this.progress / 100) * 225);
        const mins = Math.floor(totalSeconds / 60);
        const secs = totalSeconds % 60;
        this.currentTimeEl.textContent = `${mins}:${secs.toString().padStart(2, '0')}`;
      }
    }
  };


  /* ==========================================================================
     14. CHART.JS ANALYTICS (Placeholder)
     ========================================================================== */
  const AnalyticsCharts = {
    initialized: false,

    init() {
      if (this.initialized || typeof Chart === 'undefined') return;
      this.initialized = true;

      const defaultOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: {
              font: { family: "'Inter', sans-serif", size: 12 },
              color: '#475569', padding: 16, usePointStyle: true, pointStyleWidth: 8
            }
          }
        }
      };

      const brandColors = [
        'rgba(99, 102, 241, 0.8)', 'rgba(139, 92, 246, 0.8)',
        'rgba(236, 72, 153, 0.8)', 'rgba(6, 182, 212, 0.8)',
        'rgba(16, 185, 129, 0.8)', 'rgba(245, 158, 11, 0.8)'
      ];

      this._createChart('chart-categories', {
        type: 'doughnut',
        data: {
          labels: ['NLP', 'Computer Vision', 'Reinforcement Learning', 'Generative AI', 'Robotics'],
          datasets: [{ data: [35, 25, 18, 15, 7], backgroundColor: brandColors, borderWidth: 0, hoverOffset: 6 }]
        },
        options: { ...defaultOptions, cutout: '65%' }
      });

      this._createChart('chart-progress', {
        type: 'bar',
        data: {
          labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
          datasets: [{ label: 'Papers Read', data: [2, 4, 3, 5, 2, 6, 4], backgroundColor: 'rgba(99, 102, 241, 0.7)', borderRadius: 6, borderSkipped: false }]
        },
        options: { ...defaultOptions, scales: { y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,0.04)' } }, x: { grid: { display: false } } } }
      });

      this._createChart('chart-topics', {
        type: 'radar',
        data: {
          labels: ['NLP', 'Vision', 'RL', 'Ethics', 'Optimization', 'Data'],
          datasets: [{ label: 'Your Focus Areas', data: [85, 60, 45, 30, 70, 55], backgroundColor: 'rgba(99, 102, 241, 0.15)', borderColor: 'rgba(99, 102, 241, 0.8)', borderWidth: 2, pointBackgroundColor: 'rgba(99, 102, 241, 1)', pointRadius: 4 }]
        },
        options: { ...defaultOptions, scales: { r: { grid: { color: 'rgba(0,0,0,0.05)' }, angleLines: { color: 'rgba(0,0,0,0.05)' }, ticks: { display: false }, suggestedMin: 0, suggestedMax: 100 } } }
      });

      this._createChart('chart-saved', {
        type: 'line',
        data: {
          labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'],
          datasets: [{ label: 'Papers Saved', data: [3, 7, 12, 15, 22, 28], borderColor: 'rgba(99, 102, 241, 0.8)', backgroundColor: 'rgba(99, 102, 241, 0.08)', fill: true, tension: 0.4, borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#ffffff', pointBorderColor: 'rgba(99, 102, 241, 0.8)', pointBorderWidth: 2 }]
        },
        options: { ...defaultOptions, scales: { y: { beginAtZero: true, grid: { color: 'rgba(0,0,0,0.04)' } }, x: { grid: { display: false } } } }
      });
    },

    _createChart(canvasId, config) {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      if (canvas._chartInstance) canvas._chartInstance.destroy();
      canvas._chartInstance = new Chart(canvas.getContext('2d'), config);
    }
  };


  /* ==========================================================================
     15. SMOOTH SCROLLING
     ========================================================================== */
  const SmoothScrolling = {
    init() {
      document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', (e) => {
          const href = anchor.getAttribute('href');
          if (href && href !== '#') {
            const target = document.querySelector(href);
            if (target) { e.preventDefault(); target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
          }
        });
      });
    }
  };


  /* ==========================================================================
     16. BUTTON INTERACTIONS — Real API calls for Viva, Projects, etc.
     ========================================================================== */
  const ButtonInteractions = {
    init() {
      // PPT Generator (placeholder — Phase 3)
      this._placeholderBtn('generate-ppt-btn', '⬇️ Generate & Download PPT');

      // Compare button (placeholder — Phase 3)
      this._placeholderBtn('compare-analyze-btn', 'Compare Now');

      // --- REAL API: Generate Viva Questions ---
      const vivaBtn = document.getElementById('generate-viva-btn');
      if (vivaBtn) {
        vivaBtn.addEventListener('click', async () => {
          if (!AppState.paperId) { alert('Please upload a paper first.'); return; }
          vivaBtn.textContent = '🔄 Generating...';
          vivaBtn.disabled = true;
          try {
            const res = await fetch('/api/viva', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paper_id: AppState.paperId })
            });
            const data = await res.json();
            if (data.status === 'success' && data.questions) {
              this._populateViva(data.questions);
              vivaBtn.textContent = '✅ Generated!';
            } else {
              alert(data.message || 'Failed to generate viva questions.');
              vivaBtn.textContent = 'Generate Questions';
            }
          } catch (e) {
            alert('Network error generating viva questions.');
            vivaBtn.textContent = 'Generate Questions';
          }
          vivaBtn.disabled = false;
          setTimeout(() => { vivaBtn.textContent = 'Generate Questions'; }, 2000);
        });
      }

      // --- REAL API: Generate Project Ideas ---
      const projectsBtn = document.getElementById('generate-projects-btn');
      if (projectsBtn) {
        projectsBtn.addEventListener('click', async () => {
          if (!AppState.paperId) { alert('Please upload a paper first.'); return; }
          projectsBtn.textContent = '🔄 Generating...';
          projectsBtn.disabled = true;
          try {
            const res = await fetch('/api/projects', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paper_id: AppState.paperId })
            });
            const data = await res.json();
            if (data.status === 'success' && data.projects) {
              this._populateProjects(data.projects);
              projectsBtn.textContent = '✅ Generated!';
            } else {
              alert(data.message || 'Failed to generate project ideas.');
              projectsBtn.textContent = 'Generate Ideas';
            }
          } catch (e) {
            alert('Network error generating project ideas.');
            projectsBtn.textContent = 'Generate Ideas';
          }
          projectsBtn.disabled = false;
          setTimeout(() => { projectsBtn.textContent = 'Generate Ideas'; }, 2000);
        });
      }

      // --- REAL API: Generate Quiz ---
      const quizBtn = document.getElementById('generate-quiz-btn');
      if (quizBtn) {
        quizBtn.addEventListener('click', async () => {
          if (!AppState.paperId) { alert('Please upload a paper first.'); return; }
          quizBtn.textContent = '🔄 Generating...';
          quizBtn.disabled = true;
          try {
            const res = await fetch('/api/quiz', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ paper_id: AppState.paperId })
            });
            const data = await res.json();
            if (data.status === 'success' && data.quiz) {
              this._populateQuiz(data.quiz);
              quizBtn.textContent = '✅ Generated!';
            } else {
              alert(data.message || 'Failed to generate quiz.');
              quizBtn.textContent = 'Generate Quiz';
            }
          } catch (e) {
            alert('Network error generating quiz.');
            quizBtn.textContent = 'Generate Quiz';
          }
          quizBtn.disabled = false;
          setTimeout(() => { quizBtn.textContent = 'Generate Quiz'; }, 2000);
        });
      }

      // --- REAL API: Login form ---
      const loginForm = document.getElementById('login-form');
      if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = document.getElementById('login-submit-btn');
          const email = document.getElementById('login-email')?.value.trim();
          const password = document.getElementById('login-password')?.value.trim();
          const nameField = document.getElementById('login-name');
          const name = nameField ? nameField.value.trim() : '';
          const isSignup = loginForm.dataset.mode === 'signup';

          if (!email || !password) { alert('Please enter email and password.'); return; }

          if (btn) btn.textContent = isSignup ? '🔄 Creating...' : '🔄 Signing in...';

          try {
            const endpoint = isSignup ? '/api/auth/signup' : '/api/auth/login';
            const body = isSignup ? { name, email, password } : { email, password };

            const res = await fetch(endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            });
            const data = await res.json();

            if (data.status === 'success') {
              if (btn) btn.textContent = '✅ Welcome!';
              AppState.userName = data.user?.name || '';
              SessionManager._showUserGreeting(AppState.userName);
              setTimeout(() => {
                NavigationController.navigateTo('dashboard');
                if (btn) btn.textContent = 'Log In';
              }, 1000);
            } else {
              alert(data.message || 'Authentication failed.');
              if (btn) btn.textContent = isSignup ? 'Create Account' : 'Log In';
            }
          } catch (err) {
            alert('Network error. Please check if the server is running.');
            if (btn) btn.textContent = isSignup ? 'Create Account' : 'Log In';
          }
        });
      }
    },

    /** Simple placeholder button with loading animation */
    _placeholderBtn(id, originalText) {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        btn.textContent = '⏳ Processing...';
        btn.disabled = true;
        setTimeout(() => {
          btn.textContent = '✅ Done! (Demo)';
          setTimeout(() => { btn.textContent = originalText; btn.disabled = false; }, 2000);
        }, 2000);
      });
    },

    /** Populate viva accordion with real AI-generated questions */
    _populateViva(questions) {
      const accordion = document.getElementById('viva-accordion');
      if (!accordion) return;

      const levels = [
        { key: 'easy', label: 'Easy Questions', badge: 'accordion__badge--easy', badgeText: 'Easy' },
        { key: 'medium', label: 'Medium Questions', badge: 'accordion__badge--medium', badgeText: 'Medium' },
        { key: 'advanced', label: 'Advanced Questions', badge: 'accordion__badge--hard', badgeText: 'Advanced' }
      ];

      accordion.innerHTML = levels.map(level => {
        const qs = questions[level.key] || [];
        return `
          <div class="accordion__item">
            <div class="accordion__header" role="button" tabindex="0" aria-expanded="false">
              <span>${level.label}</span>
              <div style="display:flex;align-items:center;gap:var(--space-2);">
                <span class="accordion__badge ${level.badge}">${level.badgeText}</span>
                <span class="accordion__chevron" aria-hidden="true">▼</span>
              </div>
            </div>
            <div class="accordion__body">
              <div class="accordion__content">
                <ol>${qs.map(q => `<li>${this._esc(q)}</li>`).join('')}</ol>
              </div>
            </div>
          </div>
        `;
      }).join('');

      // Re-bind accordion listeners
      AccordionController.init();
    },

    /** Populate project cards with real AI-generated ideas */
    _populateProjects(projects) {
      const container = document.querySelector('#projects-section .project-cards');
      if (!container) return;

      const levels = [
        { key: 'beginner', emoji: '🌱', label: 'Beginner' },
        { key: 'intermediate', emoji: '⚡', label: 'Intermediate' },
        { key: 'advanced', emoji: '🔥', label: 'Advanced' }
      ];

      let html = '';
      levels.forEach(level => {
        const items = projects[level.key] || [];
        items.forEach(p => {
          html += `
            <div class="project-card">
              <span class="project-card__level project-card__level--${level.key}">${level.emoji} ${level.label}</span>
              <h4 class="project-card__title">${this._esc(p.title)}</h4>
              <p class="project-card__desc">${this._esc(p.description)}</p>
              ${p.tech_stack ? `<p class="project-card__desc" style="margin-top:var(--space-2);font-size:var(--text-xs);color:var(--color-brand);">🛠 ${this._esc(p.tech_stack)}</p>` : ''}
            </div>
          `;
        });
      });

      container.innerHTML = html;
    },

    /** Populate quiz section with real AI-generated questions */
    _populateQuiz(quiz) {
      const section = document.getElementById('quiz-section');
      if (!section) return;

      const header = section.querySelector('.glass-card__header');
      const scoreSection = document.getElementById('quiz-score');
      let html = '';

      // MCQs
      (quiz.mcq || []).forEach((q, i) => {
        html += `<div class="quiz-card">
          <div class="quiz-card__type">Multiple Choice</div>
          <p class="quiz-card__question">Q${i + 1}. ${this._esc(q.question)}</p>
          ${(q.options || []).map((opt, j) => {
            const letter = String.fromCharCode(65 + j);
            const isCorrect = q.correct === letter || q.correct === opt;
            return `<div class="quiz-option" data-correct="${isCorrect}"><span class="quiz-option__radio" aria-hidden="true"></span> ${this._esc(opt)}</div>`;
          }).join('')}
        </div>`;
      });

      // True/False
      (quiz.true_false || []).forEach((q, i) => {
        html += `<div class="quiz-card">
          <div class="quiz-card__type">True / False</div>
          <p class="quiz-card__question">Q${(quiz.mcq || []).length + i + 1}. ${this._esc(q.question)}</p>
          <div class="quiz-option" data-correct="${q.correct === true}"><span class="quiz-option__radio" aria-hidden="true"></span> True</div>
          <div class="quiz-option" data-correct="${q.correct === false}"><span class="quiz-option__radio" aria-hidden="true"></span> False</div>
        </div>`;
      });

      // Short Answer
      (quiz.short_answer || []).forEach((q, i) => {
        html += `<div class="quiz-card">
          <div class="quiz-card__type">Short Answer</div>
          <p class="quiz-card__question">Q${(quiz.mcq || []).length + (quiz.true_false || []).length + i + 1}. ${this._esc(q.question)}</p>
          <input type="text" class="form-input" placeholder="Type your answer..." style="max-width:300px;" />
          <p style="margin-top:var(--space-2);font-size:var(--text-xs);color:var(--color-text-tertiary);">Answer: ${this._esc(q.answer)}</p>
        </div>`;
      });

      // Replace content between header and score
      const existing = section.querySelectorAll('.quiz-card');
      existing.forEach(el => el.remove());

      if (scoreSection) {
        scoreSection.insertAdjacentHTML('beforebegin', html);
      } else if (header) {
        header.insertAdjacentHTML('afterend', html);
      }

      // Re-init quiz controller
      const total = (quiz.mcq || []).length + (quiz.true_false || []).length;
      QuizController.answered = 0;
      QuizController.total = total;
      QuizController.init();
      const scoreEl = document.querySelector('.quiz-score__number');
      if (scoreEl) scoreEl.textContent = `0/${total}`;
    },

    _esc(str) {
      const d = document.createElement('div');
      d.textContent = str || '';
      return d.innerHTML;
    }
  };


  /* ==========================================================================
     17. INITIALIZATION
     ========================================================================== */
  function init() {
    NavigationController.init();
    NavbarScrollEffect.init();
    MobileMenu.init();
    ScrollAnimations.init();
    SessionManager.init();
    UploadHandler.init();
    TabController.init();
    AccordionController.init();
    ChatInterface.init();
    TerminologySearch.init();
    QuizController.init();
    VoicePlayer.init();
    SmoothScrolling.init();
    ButtonInteractions.init();

    console.log('🧠 PaperMind AI v2.0 initialized — Phase 2 API Integration Active');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
