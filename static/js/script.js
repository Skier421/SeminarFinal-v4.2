/**
 * SeminarFinal_v2.1 - Client JavaScript
 * Handles practice/historical toggles, chart updates, and admin controls.
 */

class StockSimulator {
    constructor() {
        this.socket = null;
        this.activeMode = window.isPracticeMode ? 'practice' : 'historical';
        this.companyNames = window.companyNames || {};
        this.tickers = window.tickers || [];

        this.djiLabels = [];
        this.djiData = [];
        this.sp500Labels = [];
        this.sp500Data = [];

        this.currentPrices = {};
        this.previousPrices = {};
        this.anchorPrices = {};
        this.lastAnchorPrices = {};
        this.displayPrices = {};
        this.priceAnimationFrame = null;
        this.priceAnimationDuration = 900;
        this.holdings = {}; // Track user's current holdings
        this.cash = 0;
        this.tradeTicker = null;

        // Initialize S&P 500 availability based on start date
        if (window.startDate) {
            this.checkSP500Availability(window.startDate);
        }
        this.tradeType = null;
        this.tradePrice = 0;
        this.insiderOpportunityAvailable = false;
        this.insiderOpportunityOpen = false;
        this.reubenCelebrated = false;
        this.lastGameDate = null;

        this.init();
    }

    init() {
        this.connectSocket();
        this.initCharts();
        this.bindEvents();
        this.updateModeUI();
    }

    connectSocket() {
        this.socket = io({
            reconnection: true,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            reconnectionAttempts: 5
        });

        this.socket.on('connect', () => {
            console.log('Connected to server');
            this.socket.emit('join_room', {
                room_code: window.roomCode,
                username: window.username
            });
        });

        this.socket.on('joined_room', (data) => {
            this.activeMode = data.practice_mode ? 'practice' : 'historical';
            this.tickers = data.tickers || this.tickers;
            this.companyNames = data.company_names || this.companyNames;
            this.updateModeUI();
        });

        this.socket.on('game_state_update', (data) => this.updateGameState(data));
        this.socket.on('leaderboard_update', (data) => this.updateLeaderboard(data.leaderboard));
        this.socket.on('portfolio_update', (data) => this.updatePortfolio(data));
        this.socket.on('mode_toggled', (data) => this.handleModeToggled(data));
        this.socket.on('market_event', (data) => this.handleMarketEvent(data));
        this.socket.on('market_panic', (data) => console.log('Market panic:', data));
        this.socket.on('new_headline', (data) => this.updateHeadlineTicker(data));
        this.socket.on('insider_opportunity', (data) => this.handleInsiderOpportunity(data));
        this.socket.on('insider_rumor', (data) => this.handleInsiderRumor(data));
        this.socket.on('insider_tip', (data) => this.handleInsiderTip(data));
        this.socket.on('insider_status_updated', (data) => this.handleInsiderStatusUpdate(data));
        this.socket.on('sec_penalty', (data) => this.handleSECPenalty(data));
        this.socket.on('game_over', (data) => this.handleGameOver(data));
        this.socket.on('info', (data) => this.showPopup('Notice', data.message));
        this.socket.on('error', (data) => console.error('Server error:', data));
    }

    initCharts() {
        const djiCtx = document.getElementById('chart-dji').getContext('2d');
        const sp500Ctx = document.getElementById('chart-gspc').getContext('2d');

        const chartOptions = {
            responsive: true,
            maintainAspectRatio: false,
            animation: {
                duration: 300,
                easing: 'easeOutQuart'
            },
            elements: {
                line: {
                    tension: 0,  // Set lineTension to 0 for raw jagged movements
                    cubicInterpolationMode: 'monotone',  // Disable cubic interpolation for maximal jaggedness
                    spanGaps: false,  // Ensure data isn't being averaged over gaps
                    stepped: false  // Keep it as a line, but a raw one
                }
            },
            scales: {
                y: {
                    beginAtZero: false,
                    grace: '15%',  // Increase grace to show full range from 1929 peak to 1930s
                    ticks: {
                        callback: function(value) {
                            return '$' + value.toFixed(0);
                        }
                    }
                }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    enabled: true,
                    mode: 'index',
                    intersect: false,
                    callbacks: {
                        label: function(context) {
                            return context.dataset.label + ': $' + context.parsed.y.toFixed(2);
                        }
                    }
                }
            },
            interaction: {
                mode: 'nearest',
                axis: 'x',
                intersect: false
            },
            scales: {
                x: {
                    display: true,
                    ticks: { color: '#64748b', maxTicksLimit: 10, font: { family: 'JetBrains Mono', size: 11 } },
                    grid: { color: 'rgba(148, 163, 184, 0.12)' },
                    border: { display: false }
                },
                y: {
                    display: true,
                    ticks: {
                        color: '#64748b',
                        font: { family: 'JetBrains Mono', size: 11 },
                        callback: value => this.formatCompactCurrency(value)
                    },
                    grid: { color: 'rgba(148, 163, 184, 0.12)' },
                    border: { display: false }
                }
            }
        };
        const djiGradient = djiCtx.createLinearGradient(0, 0, 0, 300);
        djiGradient.addColorStop(0, 'rgba(245, 158, 11, 0.34)');
        djiGradient.addColorStop(1, 'rgba(245, 158, 11, 0.02)');
        const sp500Gradient = sp500Ctx.createLinearGradient(0, 0, 0, 300);
        sp500Gradient.addColorStop(0, 'rgba(56, 189, 248, 0.30)');
        sp500Gradient.addColorStop(1, 'rgba(56, 189, 248, 0.02)');

        this.djiChart = new Chart(djiCtx, {
            type: 'line',
            data: {
                labels: this.djiLabels,
                datasets: [{
                    label: this.activeMode === 'practice' ? 'Practice Index' : 'Dow Jones Industrial Average',
                    data: this.djiData,
                    borderColor: '#f97316',  // Orange color
                    backgroundColor: 'rgba(249, 115, 22, 0.1)',
                    borderWidth: 1,  // Thinner lines make 2% daily jitter look like sharp, electrified line
                    fill: true,
                    tension: 0,  // Disable curve smoothing
                    pointRadius: 0,  // Hide points for cleaner look
                    pointHoverRadius: 4,
                    pointHoverBorderWidth: 2,
                    pointHoverBackgroundColor: '#ffffff',
                    pointHoverBorderColor: '#f97316'
                }]
            },
            options: chartOptions
        });

        this.sp500Chart = new Chart(sp500Ctx, {
            type: 'line',
            data: {
                labels: this.sp500Labels,
                datasets: [{
                    label: this.activeMode === 'practice' ? 'Practice Index' : 'S&P 500',
                    data: this.sp500Data,
                    borderColor: '#38bdf8',
                    backgroundColor: sp500Gradient,
                    borderWidth: 1,  // Thinner lines make 2% daily jitter look like sharp, electrified line
                    fill: true,
                    tension: 0,  // Disable curve smoothing
                    pointRadius: 0,  // Hide points for cleaner look
                    pointHoverRadius: 5,
                    pointHoverBorderWidth: 2,
                    pointHoverBackgroundColor: '#ffffff',
                    pointHoverBorderColor: '#38bdf8'
                }]
            },
            options: chartOptions
        });
    }

    bindEvents() {
        document.querySelectorAll('.btn-buy').forEach(btn => btn.addEventListener('click', e => this.openTradeModal(e.target.dataset.ticker, 'buy')));
        document.querySelectorAll('.btn-sell').forEach(btn => btn.addEventListener('click', e => this.openTradeModal(e.target.dataset.ticker, 'sell')));
        document.getElementById('modal-close').addEventListener('click', () => this.closeModal());
        document.getElementById('modal-cancel').addEventListener('click', () => this.closeModal());
        document.getElementById('modal-confirm').addEventListener('click', () => this.executeTrade());
        document.getElementById('trade-amount').addEventListener('input', () => this.updateTradeTotal());
        const insiderButton = document.getElementById('insider-rumor-btn');
        if (insiderButton) {
            insiderButton.addEventListener('click', () => this.requestInsiderRumor());
        }
        const gameOverClose = document.getElementById('game-over-close');
        if (gameOverClose) {
            gameOverClose.addEventListener('click', () => document.getElementById('game-over-overlay').classList.remove('visible'));
        }

        if (window.isAdmin) {
            document.getElementById('play-pause-btn').addEventListener('click', () => this.socket.emit('admin_toggle_play'));

            const modeSwitch = document.getElementById('mode-switch');
            if (modeSwitch) {
                modeSwitch.checked = this.activeMode === 'practice';
                modeSwitch.addEventListener('change', () => this.socket.emit('toggle_mode'));
            }
        }

        document.getElementById('trade-modal').addEventListener('click', e => {
            if (e.target.id === 'trade-modal') {
                this.closeModal();
            }
        });
    }

    updateGameState(data) {
        const displayDate = data.display_date || data.current_date;
        document.getElementById('current-date').textContent = displayDate;

        const statusIndicator = document.getElementById('status-indicator');
        const statusText = document.getElementById('status-text');
        const isPlaying = data.game_state === 'playing';

        statusIndicator.classList.toggle('playing', isPlaying);
        statusText.textContent = isPlaying ? 'Playing' : 'Paused';
        if (window.isAdmin) {
            document.getElementById('play-pause-btn').innerHTML = isPlaying ? '<span class="btn-icon">⏸</span> Pause' : '<span class="btn-icon">▶</span> Play';
        }

        this.activeMode = data.practice_mode ? 'practice' : 'historical';
        this.tickers = data.tickers || this.tickers;
        this.companyNames = data.company_names || this.companyNames;
        this.updateModeUI();
        this.updateHeadlineTicker(data);
        if (data.insider_opportunity) {
            this.handleInsiderOpportunity(data.insider_opportunity);
        }
        if (data.market_event) {
            this.handleMarketEvent(data.market_event);
        }
        this.handleDateDrivenEvents(data.current_date);

        // Populate charts with historical price data
        if (data.historical_prices) {
            this.populateChartsFromHistorical(data.historical_prices, data.current_date);
        }

        this.animateMarketTo(data.prices || {}, data.tickers || [], data.current_date);
    }

    populateChartsFromHistorical(historicalPrices, currentDate) {
        if (!historicalPrices) return;

        // Populate DJI chart
        if (historicalPrices['^DJI']) {
            this.djiLabels = Object.keys(historicalPrices['^DJI']).sort();
            this.djiData = this.djiLabels.map(date => historicalPrices['^DJI'][date]);
            this.djiChart.data.labels = this.djiLabels;
            this.djiChart.data.datasets[0].data = this.djiData;
            this.djiChart.update('none');
        }

        // Populate S&P 500 chart
        if (historicalPrices['^GSPC']) {
            this.sp500Labels = Object.keys(historicalPrices['^GSPC']).sort();
            this.sp500Data = this.sp500Labels.map(date => historicalPrices['^GSPC'][date]);
            this.sp500Chart.data.labels = this.sp500Labels;
            this.sp500Chart.data.datasets[0].data = this.sp500Data;
            this.sp500Chart.update('none');
        }
    }

    updatePrices(prices, tickers = []) {
        tickers = tickers.length ? tickers : Object.keys(prices || {});

        document.querySelectorAll('.stock-card').forEach(card => {
            const ticker = card.dataset.ticker;
            const priceEl = document.getElementById(`price-${ticker}`);
            const changeEl = document.getElementById(`change-${ticker}`);
            const statusEl = document.getElementById(`status-${ticker}`);
            const buyBtn = card.querySelector('.btn-buy');
            const sellBtn = card.querySelector('.btn-sell');
            const visible = tickers.includes(ticker);

            card.style.display = visible ? '' : 'none';
            if (!visible) return;

            const price = prices[ticker];
            const companyName = this.companyNames[ticker] || (ticker === 'GLOBEX' ? 'Practice Index' : ticker);
            card.querySelector('.company-name').textContent = companyName;

            if (price === undefined || price === null) {
                priceEl.textContent = '--';
                changeEl.textContent = '';
                statusEl.textContent = this.activeMode === 'practice' ? '' : 'Not yet IPO’d';
                statusEl.className = this.activeMode === 'practice' ? 'stock-status' : 'stock-status unavailable';
                buyBtn.disabled = true;
                sellBtn.disabled = true;
                return;
            }

            const currentPrice = Number(priceEl.textContent.replace(/[$,]/g, '')) || 0;
            if (Math.abs(price - currentPrice) > 0.01) {
                this.animateValue(priceEl, currentPrice, price, 300);
            }
            buyBtn.disabled = false;
            sellBtn.disabled = false;

            const prevPrice = this.lastAnchorPrices[ticker];
            const targetPrice = this.anchorPrices[ticker] ?? price;
            if (prevPrice && prevPrice !== targetPrice) {
                const change = ((targetPrice - prevPrice) / prevPrice) * 100;
                changeEl.textContent = `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`;
                changeEl.className = `price-change ${change >= 0 ? 'positive' : 'negative'}`;
                card.classList.toggle('price-rising', change > 0);
                card.classList.toggle('price-falling', change < 0);
            } else {
                changeEl.textContent = '';
                card.classList.remove('price-rising', 'price-falling');
            }

            statusEl.textContent = '';
            statusEl.className = 'stock-status';
        });
    }

    animateMarketTo(targetPrices, tickers = [], currentDate) {
        if (this.priceAnimationFrame) {
            cancelAnimationFrame(this.priceAnimationFrame);
        }

        const previousAnchorPrices = Object.keys(this.anchorPrices).length ? this.anchorPrices : this.currentPrices;
        this.lastAnchorPrices = { ...previousAnchorPrices };
        this.previousPrices = { ...previousAnchorPrices };
        this.anchorPrices = { ...targetPrices };
        tickers = tickers.length ? tickers : Object.keys(targetPrices);

        const startPrices = {};
        tickers.forEach(ticker => {
            const currentDisplay = this.displayPrices[ticker];
            const previous = this.currentPrices[ticker];
            const target = targetPrices[ticker];
            startPrices[ticker] = currentDisplay ?? previous ?? target;
        });

        const startedAt = performance.now();
        const step = (now) => {
            const progress = Math.min((now - startedAt) / this.priceAnimationDuration, 1);
            const interpolatedPrices = {};

            tickers.forEach(ticker => {
                const start = startPrices[ticker];
                const target = targetPrices[ticker];
                if (start === undefined || start === null || target === undefined || target === null) {
                    if (target !== undefined && target !== null) {
                        interpolatedPrices[ticker] = target;
                    }
                    return;
                }

                interpolatedPrices[ticker] = start + ((target - start) * progress);
            });

            this.displayPrices = interpolatedPrices;
            this.currentPrices = progress === 1 ? { ...targetPrices } : { ...interpolatedPrices };
            this.updatePrices(interpolatedPrices, tickers);
            this.updateCharts(currentDate, interpolatedPrices);
            this.updateLivePortfolioValues(interpolatedPrices);

            if (progress < 1) {
                this.priceAnimationFrame = requestAnimationFrame(step);
            } else {
                this.priceAnimationFrame = null;
                this.displayPrices = { ...targetPrices };
                this.currentPrices = { ...targetPrices };
            }
        };

        this.priceAnimationFrame = requestAnimationFrame(step);
    }

    updateCharts(currentDate, prices) {
        this.resetChartsOnDateJump(currentDate);
        const practiceValue = prices['GLOBEX'] ?? prices['^DJI'] ?? prices['^GSPC'];
        const djiPrice = this.activeMode === 'practice' ? practiceValue : prices['^DJI'];
        const sp500Price = this.activeMode === 'practice' ? practiceValue : prices['^GSPC'];

        if (djiPrice !== undefined && djiPrice !== null) {
            this.addChartPoint(this.djiChart, this.djiLabels, this.djiData, currentDate, djiPrice);
            const djiValueEl = document.getElementById('dji-value');
            djiValueEl.textContent = this.formatCurrency(djiPrice);
            this.updateChartMovement('chart-dji', '^DJI', djiPrice);
        }
        if (sp500Price !== undefined && sp500Price !== null) {
            this.addChartPoint(this.sp500Chart, this.sp500Labels, this.sp500Data, currentDate, sp500Price);
            const sp500ValueEl = document.getElementById('sp500-value');
            sp500ValueEl.textContent = this.formatCurrency(sp500Price);
            this.updateChartMovement('chart-gspc', '^GSPC', sp500Price);
        }

        requestAnimationFrame(() => {
            try {
                if (this.djiChart && this.djiLabels.length > 0 && this.djiData.length > 0) {
                    this.djiChart.update('none');
                }
            } catch (e) {
                console.error('DJI chart update failed:', e, { labels: this.djiLabels, data: this.djiData });
            }
            try {
                if (this.sp500Chart && this.sp500Labels.length > 0 && this.sp500Data.length > 0) {
                    this.sp500Chart.update('none');
                }
            } catch (e) {
                console.error('SP500 chart update failed:', e, { labels: this.sp500Labels, data: this.sp500Data });
            }
        });
    }

    addChartPoint(chart, labels, data, date, value) {
        if (value === undefined || value === null) return;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            console.error('Invalid chart value:', { date, value, type: typeof value });
            return;
        }

        const lastLabel = labels[labels.length - 1];
        if (lastLabel === date) {
            data[data.length - 1] = value;
        } else {
            labels.push(date);
            data.push(value);
        }
        this.trimChartToPastTwentyYears(labels, data, date);

        if (labels.length !== data.length) {
            console.error('Labels and data array length mismatch:', { labelsLength: labels.length, dataLength: data.length, date, value });
            const minLen = Math.min(labels.length, data.length);
            labels.length = minLen;
            data.length = minLen;
        }

        chart.data.labels = labels;
        chart.data.datasets[0].data = this.smoothData(data);
        console.log(`Chart point added: ${date}, value=${value}, labels.length=${labels.length}, data.length=${data.length}`);
    }

    trimChartToPastTwentyYears(labels, data, currentDate) {
        const current = new Date(currentDate);
        if (Number.isNaN(current.getTime())) {
            console.error('Invalid current date for trim:', currentDate);
            return;
        }

        const cutoff = new Date(current);
        cutoff.setFullYear(cutoff.getFullYear() - 20);

        let removed = 0;
        while (labels.length > 1) {
            const labelDate = new Date(labels[0]);
            if (Number.isNaN(labelDate.getTime())) {
                console.error('Invalid label date:', labels[0]);
                labels.shift();
                data.shift();
                removed++;
                continue;
            }
            if (labelDate >= cutoff) break;
            labels.shift();
            data.shift();
            removed++;
        }

        if (removed > 0) {
            console.log(`Trimmed ${removed} points before ${cutoff.toISOString().split('T')[0]}`);
        }
    }

    resetChartsOnDateJump(currentDate) {
        if (!currentDate || !this.djiLabels.length) return;

        const latestDate = new Date(currentDate);
        const lastChartDate = new Date(this.djiLabels[this.djiLabels.length - 1]);
        if (Number.isNaN(latestDate.getTime()) || Number.isNaN(lastChartDate.getTime())) return;

        const isBackward = latestDate < lastChartDate;

        console.log(`Date jump check: current=${currentDate}, lastChart=${this.djiLabels[this.djiLabels.length - 1]}, isBackward=${isBackward}`);

        if (isBackward) {
            console.warn(`Clearing charts due to backward date jump`);
            this.clearCharts();
        }
    }

    updateChartMovement(canvasId, ticker, price) {
        const wrapper = document.getElementById(canvasId)?.closest('.chart-wrapper');
        const prevPrice = this.previousPrices[ticker];
        if (!wrapper || !prevPrice || prevPrice === price) return;

        wrapper.classList.toggle('price-rising', price > prevPrice);
        wrapper.classList.toggle('price-falling', price < prevPrice);
    }

    clearCharts() {
        this.djiLabels.length = 0;
        this.djiData.length = 0;
        this.sp500Labels.length = 0;
        this.sp500Data.length = 0;
        this.djiChart.data.labels = [];
        this.djiChart.data.datasets[0].data = [];
        this.sp500Chart.data.labels = [];
        this.sp500Chart.data.datasets[0].data = [];
        this.djiChart.update();
        this.sp500Chart.update();
        document.getElementById('dji-value').textContent = '--';
        document.getElementById('sp500-value').textContent = '--';
    }

    handleModeToggled(data) {
        this.activeMode = data.practice_mode ? 'practice' : 'historical';
        this.tickers = data.tickers || this.tickers;
        this.companyNames = data.company_names || this.companyNames;
        const modeSwitch = document.getElementById('mode-switch');
        if (modeSwitch) {
            modeSwitch.checked = this.activeMode === 'practice';
        }
        this.clearCharts();
        this.updateModeUI();
    }

    updateModeUI() {
        const isPractice = this.activeMode === 'practice';
        document.getElementById('dji-chart-title').textContent = isPractice ? 'Practice Index (GLOBEX)' : 'Dow Jones Industrial Average (^DJI)';
        this.djiChart.data.datasets[0].label = isPractice ? 'Practice Index' : 'Dow Jones';
        this.djiChart.update();
        
        // Hide second chart in practice mode, show in historical mode
        const sp500ChartWrapper = document.getElementById('sp500-chart-wrapper');
        if (isPractice) {
            sp500ChartWrapper.style.display = 'none';
        } else {
            sp500ChartWrapper.style.display = '';
            document.getElementById('sp500-chart-title').textContent = 'S&P 500 (^GSPC)';
            this.sp500Chart.data.datasets[0].label = 'S&P 500';
            this.sp500Chart.update();
        }

        document.querySelectorAll('.stock-card').forEach(card => {
            const ticker = card.dataset.ticker;
            if (isPractice) {
                card.style.display = ticker === 'GLOBEX' ? '' : 'none';
            } else {
                card.style.display = ticker === '^DJI' || ticker === '^GSPC' ? '' : 'none';
            }
        });
    }

    updateHeadlineTicker(data) {
        const headlineEl = document.getElementById('headline-text');
        const yearEl = document.getElementById('news-year-label');
        if (!headlineEl || !data) return;

        const dateString = data.current_date || data.date;
        const year = data.year || (dateString ? dateString.slice(0, 4) : null);

        if (data.headline) {
            headlineEl.textContent = data.headline;
        }
        if (yearEl && year) {
            yearEl.textContent = `Year: ${year}`;
        }
    }

    handleMarketEvent(data) {
        if (!data) return;

        if (data.type === 'sp500_launch') {
            this.handleSP500Launch();
            this.showPopup('S&P 500 Now Open', data.message || 'The S&P 500 is now available to buy.');
            return;
        }

        if (data.type === 'reuben_born') {
            this.showReubenCelebration();
            return;
        }

        if (data.message) {
            this.showPopup('Market Update', data.message);
        }
    }

    handleSP500Launch() {
        const chartsRow = document.getElementById('charts-row');
        const sp500Column = document.getElementById('sp500-column');
        const sp500Placeholder = document.getElementById('sp500-placeholder');
        const buyBtn = document.getElementById('btn-buy-^GSPC');
        const sellBtn = document.getElementById('btn-sell-^GSPC');

        // Remove full-width class to enable side-by-side layout
        chartsRow.classList.remove('full-width');

        // Hide placeholder, show S&P 500 column
        sp500Placeholder.style.display = 'none';
        sp500Column.style.display = 'flex';

        // Enable buttons
        if (buyBtn) buyBtn.disabled = false;
        if (sellBtn) sellBtn.disabled = false;
    }

    checkSP500Availability(currentDate) {
        if (!currentDate) return;

        const sp500IPODate = '1957-03-04';
        const chartsRow = document.getElementById('charts-row');
        const djiColumn = document.getElementById('dji-column');
        const sp500Column = document.getElementById('sp500-column');
        const sp500Placeholder = document.getElementById('sp500-placeholder');
        const buyBtn = document.getElementById('btn-buy-^GSPC');
        const sellBtn = document.getElementById('btn-sell-^GSPC');
        const statusEl = document.getElementById('status-^GSPC');

        if (currentDate < sp500IPODate) {
            // Before IPO: full-width DJI, show placeholder, disable buttons
            chartsRow.classList.add('full-width');
            djiColumn.style.width = '100%';
            sp500Column.style.display = 'none';
            sp500Placeholder.style.display = 'flex';
            if (buyBtn) buyBtn.disabled = true;
            if (sellBtn) sellBtn.disabled = true;
            if (statusEl) {
                statusEl.textContent = 'Not yet IPO\'d';
                statusEl.className = 'stock-status unavailable';
            }
        } else {
            // After IPO: side-by-side layout, show S&P 500, enable buttons
            chartsRow.classList.remove('full-width');
            djiColumn.style.width = '50%';
            sp500Column.style.width = '50%';
            sp500Placeholder.style.display = 'none';
            sp500Column.style.display = 'flex';
            if (buyBtn) buyBtn.disabled = false;
            if (sellBtn) sellBtn.disabled = false;
        }
    }

    handleDateDrivenEvents(currentDate) {
        if (!currentDate) return;

        // Check S&P 500 availability based on IPO date
        this.checkSP500Availability(currentDate);

        if (currentDate < '1980-01-01') {
            this.reubenCelebrated = false;
        }

        if (!this.reubenCelebrated && currentDate >= '1980-01-01') {
            this.showReubenCelebration();
        }

        this.lastGameDate = currentDate;
    }

    showReubenCelebration() {
        if (this.reubenCelebrated) return;
        this.reubenCelebrated = true;
        const existing = document.querySelector('.reuben-celebration');
        if (existing) {
            existing.remove();
        }

        const overlay = document.createElement('div');
        overlay.className = 'reuben-celebration';
        const emojis = ['🎉', '🍺', '🍻', '🎊', '🍺', '✨', '🍻', '🎉'];
        overlay.innerHTML = `
            <div class="reuben-card">
                <div class="reuben-emoji-row">🍺 🎉 🍻 🎊 🍺</div>
                <h2>Reuben Seidl is born!</h2>
                <p>🍺🍺🍺 A legendary market event has occurred. 🍺🍺🍺</p>
            </div>
        `;

        for (let i = 0; i < 90; i += 1) {
            const piece = document.createElement('span');
            piece.className = 'reuben-confetti';
            piece.textContent = emojis[i % emojis.length];
            piece.style.left = `${Math.random() * 100}%`;
            piece.style.animationDelay = `${Math.random() * 1.8}s`;
            piece.style.animationDuration = `${2.4 + Math.random() * 2.2}s`;
            piece.style.fontSize = `${18 + Math.random() * 22}px`;
            overlay.appendChild(piece);
        }

        document.body.appendChild(overlay);
        setTimeout(() => overlay.classList.add('visible'), 20);
        setTimeout(() => {
            if (!overlay.isConnected) return;
            overlay.classList.remove('visible');
            setTimeout(() => overlay.remove(), 600);
        }, 7000);
    }

    showPopup(title, message) {
        const existingPopup = document.querySelector('.market-popup');
        if (existingPopup) {
            existingPopup.remove();
        }

        const popup = document.createElement('div');
        popup.className = 'market-popup';
        popup.innerHTML = `
            <button class="market-popup-close" type="button">&times;</button>
            <strong>${title}</strong>
            <span>${message}</span>
        `;

        popup.querySelector('.market-popup-close').addEventListener('click', () => {
            popup.classList.remove('visible');
            setTimeout(() => popup.remove(), 250);
        });

        document.body.appendChild(popup);
        setTimeout(() => popup.classList.add('visible'), 20);
        setTimeout(() => {
            if (!popup.isConnected) return;
            popup.classList.remove('visible');
            setTimeout(() => popup.remove(), 250);
        }, 6000);
    }

    handleInsiderOpportunity(data) {
        const card = document.getElementById('insider-card');
        const message = document.getElementById('insider-message');
        const button = document.getElementById('insider-rumor-btn');
        if (!card || !message || !button || !data) return;

        card.classList.toggle('available', !!data.available);
        message.textContent = data.available ? 'Psst... I might know something.' : (data.message || 'No rumor available right now.');
        button.disabled = !data.available;
        if (data.available && !this.insiderOpportunityAvailable && !this.insiderOpportunityOpen) {
            this.showInsiderOpportunityPopup();
        }
        this.insiderOpportunityAvailable = !!data.available;
    }

    requestInsiderRumor() {
        const button = document.getElementById('insider-rumor-btn');
        if (button) button.disabled = true;
        this.closeInsiderOpportunityPopup();
        this.socket.emit('request_insider_rumor');
    }

    handleInsiderRumor(data) {
        this.showPopup('Insider Rumor', data.headline || data.message || 'No details available.');
    }

    handleInsiderTip(data) {
        // Noir-style popup: Black background, Neon Green text
        const existing = document.querySelector('.insider-tip-modal');
        if (existing) existing.remove();

        const modal = document.createElement('div');
        modal.className = 'insider-tip-modal';
        modal.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: #000000;
            border: 2px solid #00ff00;
            border-radius: 8px;
            padding: 30px;
            z-index: 10000;
            max-width: 500px;
            box-shadow: 0 0 20px rgba(0, 255, 0, 0.5);
        `;

        const message = document.createElement('div');
        message.style.cssText = `
            color: #00ff00;
            font-family: 'Courier New', monospace;
            font-size: 18px;
            font-weight: bold;
            text-align: center;
            margin-bottom: 20px;
            line-height: 1.6;
        `;
        message.textContent = data.tip;

        const warning = document.createElement('div');
        warning.style.cssText = `
            color: #ff0000;
            font-family: 'Courier New', monospace;
            font-size: 14px;
            text-align: center;
            margin-top: 20px;
            font-weight: bold;
        `;
        warning.textContent = data.message;

        const closeBtn = document.createElement('button');
        closeBtn.textContent = 'ACKNOWLEDGE';
        closeBtn.style.cssText = `
            background: #00ff00;
            color: #000000;
            border: none;
            padding: 10px 20px;
            font-family: 'Courier New', monospace;
            font-weight: bold;
            font-size: 14px;
            cursor: pointer;
            margin-top: 20px;
            display: block;
            margin-left: auto;
            margin-right: auto;
        `;
        closeBtn.onclick = () => modal.remove();

        modal.appendChild(message);
        modal.appendChild(warning);
        modal.appendChild(closeBtn);
        document.body.appendChild(modal);

        // Auto-remove after 10 seconds
        setTimeout(() => {
            if (modal.parentNode) modal.remove();
        }, 10000);
    }

    showInsiderOpportunityPopup() {
        const existing = document.querySelector('.insider-opportunity-modal');
        if (existing) existing.remove();

        this.insiderOpportunityOpen = true;
        const modal = document.createElement('div');
        modal.className = 'insider-opportunity-modal';
        modal.innerHTML = `
            <div class="insider-opportunity-card">
                <button class="insider-opportunity-close" type="button">&times;</button>
                <span class="insider-opportunity-kicker">Private Tip</span>
                <h2>Psst... I might know something.</h2>
                <p>Want to hear the secret?</p>
                <div class="insider-risk">
                    SEC audit risk: viewing this tip carries a <strong>75% chance</strong> of an audit. If audited, <strong>60% of your cash</strong> will be seized.
                </div>
                <div class="insider-opportunity-actions">
                    <button class="btn btn-secondary insider-decline" type="button">Not Worth It</button>
                    <button class="btn btn-warning insider-accept" type="button">Hear the Secret</button>
                </div>
            </div>
        `;

        modal.querySelector('.insider-opportunity-close').addEventListener('click', () => this.closeInsiderOpportunityPopup());
        modal.querySelector('.insider-decline').addEventListener('click', () => this.closeInsiderOpportunityPopup());
        modal.querySelector('.insider-accept').addEventListener('click', () => this.requestInsiderRumor());
        document.body.appendChild(modal);
        setTimeout(() => modal.classList.add('visible'), 20);
    }

    closeInsiderOpportunityPopup() {
        const modal = document.querySelector('.insider-opportunity-modal');
        this.insiderOpportunityOpen = false;
        if (!modal) return;
        modal.classList.remove('visible');
        setTimeout(() => modal.remove(), 250);
    }

    handleInsiderStatusUpdate(data) {
        if (data && data.message) {
            this.showPopup('Insider Update', data.message);
        }
    }

    handleSECPenalty(data) {
        this.cash = Number(data.cash_remaining ?? this.cash);
        document.getElementById('cash-balance').textContent = this.formatCurrency(this.cash);
        this.updateLivePortfolioValues(this.currentPrices);
        this.showPopup('SEC Enforcement', data.message || `Penalty: ${this.formatCurrency(data.penalty)}`);
    }

    handleGameOver(data) {
        const overlay = document.getElementById('game-over-overlay');
        if (!overlay || !data) return;

        document.getElementById('game-over-date').textContent = `Final date: ${data.current_date}`;
        document.getElementById('game-over-worth').textContent = this.formatCurrency(data.net_worth);
        document.getElementById('game-over-rank').textContent = `#${data.rank} of ${data.total_players}`;

        const podium = document.getElementById('game-over-podium');
        podium.innerHTML = (data.leaderboard || []).slice(0, 3).map(entry => `
            <div class="game-over-podium-row ${entry.username === window.username ? 'you' : ''}">
                <span>#${entry.rank}</span>
                <strong>${entry.username}${entry.username === window.username ? ' (You)' : ''}</strong>
                <em>${this.formatCurrency(entry.net_worth)}</em>
            </div>
        `).join('');

        overlay.classList.add('visible');
    }

    openTradeModal(ticker, type) {
        this.tradeTicker = ticker;
        this.tradeType = type;
        this.tradePrice = this.currentPrices[ticker] || 0;
        document.getElementById('modal-title').textContent = type === 'buy' ? `Buy ${ticker}` : `Sell ${ticker}`;
        document.getElementById('modal-ticker').textContent = ticker;
        document.getElementById('modal-price').textContent = this.formatCurrency(this.tradePrice);
        
        // Both buy and sell now use dollar amounts
        const inputLabel = document.getElementById('trade-input-label');
        const inputField = document.getElementById('trade-amount');
        const totalLabel = document.getElementById('trade-total-label');
        
        inputLabel.textContent = 'Amount ($)';
        inputField.placeholder = 'Dollar amount';
        totalLabel.textContent = type === 'buy' ? 'Shares to buy:' : 'Shares to sell:';
        
        if (type === 'buy') {
            inputField.value = '100';
        } else {
            // For selling, default to selling $100 worth
            inputField.value = '100';
        }
        
        this.updateTradeTotal();
        document.getElementById('trade-modal').classList.add('active');
    }

    closeModal() {
        document.getElementById('trade-modal').classList.remove('active');
    }

    updateTradeTotal() {
        const dollarAmount = parseFloat(document.getElementById('trade-amount').value) || 0;
        const shares = dollarAmount / this.tradePrice;
        
        document.getElementById('trade-total').textContent = shares.toFixed(4) + ' shares';
    }

    executeTrade() {
        const dollarAmount = parseFloat(document.getElementById('trade-amount').value);
        if (!this.tradeTicker || !dollarAmount || dollarAmount <= 0) {
            console.error('Invalid trade data');
            return;
        }
        
        const tradeData = {
            ticker: this.tradeTicker
        };
        
        if (this.tradeType === 'buy') {
            // For buy: send the dollar amount
            tradeData.amount = dollarAmount;
        } else {
            // For sell: calculate shares from dollar amount and validate holdings
            const shares = dollarAmount / this.tradePrice;
            const currentShares = this.holdings[this.tradeTicker] || 0;
            
            if (shares > currentShares) {
                alert(`You only have ${currentShares.toFixed(4)} shares of ${this.tradeTicker}. You cannot sell $${dollarAmount.toFixed(2)} worth.`);
                return;
            }
            
            tradeData.shares = shares;
        }
        
        this.socket.emit(this.tradeType === 'buy' ? 'buy_stock' : 'sell_stock', tradeData);
        this.closeModal();
    }

    updateLeaderboard(entries) {
        const list = document.getElementById('leaderboard-list');
        list.innerHTML = entries.map((entry, index) => {
            const rank = entry.rank || index + 1;
            const rankClass = rank === 1 ? 'gold' : rank === 2 ? 'silver' : rank === 3 ? 'bronze' : 'other';
            const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank;
            const isCurrentUser = entry.username === window.username;
            return `
            <div class="leaderboard-item ${isCurrentUser ? 'current-user' : ''}">
                <span class="leaderboard-rank ${rankClass}">${medal}</span>
                <div class="leaderboard-info">
                    <span class="leaderboard-name ${isCurrentUser ? 'you' : ''}">${entry.username}${isCurrentUser ? ' (You)' : ''}</span>
                    <span class="leaderboard-subtitle">${rank === 1 ? 'Market leader' : rank <= 3 ? 'Top performer' : 'Investor'}</span>
                </div>
                <span class="leaderboard-worth">${this.formatCurrency(entry.net_worth)}</span>
            </div>
        `;
        }).join('');
    }

    updatePortfolio(data) {
        this.cash = Number(data.cash || 0);
        this.holdings = data.holdings || {};
        document.getElementById('cash-balance').textContent = this.formatCurrency(data.cash);
        this.updateLivePortfolioValues(this.currentPrices);
        
        const holdingsList = document.getElementById('holdings-list');
        if (Object.keys(this.holdings).length === 0) {
            holdingsList.innerHTML = '<p class="empty-message">No holdings yet</p>';
        } else {
            holdingsList.innerHTML = Object.entries(this.holdings).map(([ticker, shares]) => `
                <div class="holding-item">
                    <span class="holding-ticker">${ticker}</span>
                    <span class="holding-shares">${Number(shares).toFixed(2)} shares</span>
                    <span class="holding-value">${this.formatCurrency((this.currentPrices[ticker] || 0) * Number(shares))}</span>
                </div>
            `).join('');
        }
    }

    updateLivePortfolioValues(prices = {}) {
        let holdingsValue = 0;
        Object.entries(this.holdings || {}).forEach(([ticker, shares]) => {
            holdingsValue += Number(shares) * Number(prices[ticker] || 0);
        });

        document.getElementById('holdings-value').textContent = this.formatCurrency(holdingsValue);
        document.getElementById('net-worth').textContent = this.formatCurrency(this.cash + holdingsValue);

        document.querySelectorAll('.holding-item').forEach(item => {
            const ticker = item.querySelector('.holding-ticker')?.textContent;
            const shares = Number(this.holdings[ticker] || 0);
            const valueEl = item.querySelector('.holding-value');
            if (valueEl) {
                valueEl.textContent = this.formatCurrency(shares * Number(prices[ticker] || 0));
            }
        });
    }

    formatCurrency(value) {
        return `$${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }

    formatCompactCurrency(value) {
        const number = Number(value || 0);
        if (Math.abs(number) >= 1000) {
            return `$${(number / 1000).toFixed(1)}k`;
        }
        return `$${number.toFixed(0)}`;
    }

    animateValue(element, start, end, duration = 500) {
        if (!element) return;
        const startTime = performance.now();
        const diff = end - start;

        const update = (currentTime) => {
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const easeProgress = 1 - Math.pow(1 - progress, 3);
            const current = start + (diff * easeProgress);
            element.textContent = this.formatCurrency(current);
            if (progress < 1) {
                requestAnimationFrame(update);
            }
        };
        requestAnimationFrame(update);
    }

    smoothData(data, smoothingFactor = 0.3) {
        if (!data || data.length < 3) return data;
        const smoothed = [...data];
        for (let i = 1; i < smoothed.length - 1; i++) {
            smoothed[i] = (data[i - 1] * smoothingFactor) + (data[i] * (1 - 2 * smoothingFactor)) + (data[i + 1] * smoothingFactor);
        }
        return smoothed;
    }

    lerp(start, end, t) {
        return start + (end - start) * t;
    }

    animateValue(element, start, end, duration = 400) {
        if (!element) return;
        const startTime = performance.now();
        const diff = end - start;

        const update = (currentTime) => {
            const elapsed = currentTime - startTime;
            const progress = Math.min(elapsed / duration, 1);
            const easeProgress = 1 - Math.pow(1 - progress, 3);
            const current = start + (diff * easeProgress);
            element.textContent = this.formatCurrency(current);
            if (progress < 1) {
                requestAnimationFrame(update);
            }
        };
        requestAnimationFrame(update);
    }
}

document.addEventListener('DOMContentLoaded', () => new StockSimulator());
