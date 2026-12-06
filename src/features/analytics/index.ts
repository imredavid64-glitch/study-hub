import { state } from '../../core/state.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { createIcons } from '../../ui/icons.js';
import { Chart } from 'chart.js';

export function analyticsFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in';
  container.id = 'analytics-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Analytics</h1>
        <p class="text-[var(--color-muted)]">Track your learning progress, subject distribution and study trends</p>
      </div>
    </div>

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" id="analytics-metrics"></div>

    <div id="analytics-tabs"></div>
    <div id="overview-panel"></div>
    <div id="heatmap-panel" class="hidden"></div>
    <div id="predictions-panel" class="hidden"></div>
    <div id="insights-panel" class="hidden"></div>
  `;

  const metricsGrid = container.querySelector('#analytics-metrics') as HTMLDivElement;
  const analyticsTabs = container.querySelector('#analytics-tabs') as HTMLDivElement;
  const panels = {
    overview: container.querySelector('#overview-panel') as HTMLDivElement,
    heatmap: container.querySelector('#heatmap-panel') as HTMLDivElement,
    predictions: container.querySelector('#predictions-panel') as HTMLDivElement,
    insights: container.querySelector('#insights-panel') as HTMLDivElement,
  };

  function render(): void {
    const tabsEl = Tabs({
      tabs: [
        { id: 'overview', label: 'Overview', icon: 'bar-chart' },
        { id: 'heatmap', label: 'Heatmap', icon: 'calendar' },
        { id: 'predictions', label: 'Predictions', icon: 'trending-up' },
        { id: 'insights', label: 'Insights', icon: 'lightbulb' },
      ],
      activeTab: 'overview',
      onChange: switchPanel,
      variant: 'pills',
    });
    analyticsTabs.innerHTML = '';
    analyticsTabs.appendChild(tabsEl);

    renderOverviewPanel();
    switchPanel('overview');
    createIcons();
  }

  function switchPanel(tab: string): void {
    panels.overview.classList.toggle('hidden', tab !== 'overview');
    panels.heatmap.classList.toggle('hidden', tab !== 'heatmap');
    panels.predictions.classList.toggle('hidden', tab !== 'predictions');
    panels.insights.classList.toggle('hidden', tab !== 'insights');
    if (tab === 'overview') renderOverviewPanel();
    if (tab === 'heatmap') renderHeatmapPanel();
    if (tab === 'predictions') renderPredictionsPanel();
    if (tab === 'insights') renderInsightsPanel();
  }

  function renderOverviewPanel(): void {
    const { sessions, goals } = state.getState();

    const totalMinutes = sessions.reduce((sum, s) => sum + (s.actualMinutes || s.plannedMinutes || 0), 0);
    const totalSessions = sessions.length;
    const avgQuality =
      sessions.length > 0
        ? Math.round((sessions.reduce((sum, s) => sum + (s.quality || 5), 0) / sessions.length) * 10) / 10
        : 0;
    const activeGoals = goals.filter(g => g.status === 'active').length;

    const subjectMinutes: Record<string, number> = {};
    sessions.forEach(s => {
      subjectMinutes[s.subject] = (subjectMinutes[s.subject] || 0) + (s.actualMinutes || s.plannedMinutes || 0);
    });

    metricsGrid.innerHTML = `
      <div class="card p-4">
        <div class="card-title text-sm font-medium text-[var(--color-text)]">Total Study Time</div>
        <div class="text-2xl font-bold text-[var(--color-text)]">${Math.round(totalMinutes / 60)}h</div>
        <div class="text-xs text-[var(--color-muted)] mt-1">${totalMinutes} minutes across ${totalSessions} sessions</div>
      </div>
      <div class="card p-4">
        <div class="card-title text-sm font-medium text-[var(--color-text)]">Avg. Session Quality</div>
        <div class="text-2xl font-bold text-[var(--color-text)]">${avgQuality}/10</div>
        <div class="text-xs text-[var(--color-muted)] mt-1">Based on ${totalSessions} rated sessions</div>
      </div>
      <div class="card p-4">
        <div class="card-title text-sm font-medium text-[var(--color-text)]">Active Goals</div>
        <div class="text-2xl font-bold text-[var(--color-text)]">${activeGoals}</div>
        <div class="text-xs text-[var(--color-muted)] mt-1">Goals currently in progress</div>
      </div>
      <div class="card p-4">
        <div class="card-title text-sm font-medium text-[var(--color-text)]">Study Streak</div>
        <div class="text-2xl font-bold text-[var(--color-text)]">0d</div>
        <div class="text-xs text-[var(--color-muted)] mt-1">Consecutive days with study time</div>
      </div>
    `;

    panels.overview.innerHTML = `
      <div class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <div class="card p-6">
          <div class="card-header mb-4">
            <div class="card-title">Study Time Trend</div>
            <div class="card-description">Last 14 days</div>
          </div>
          <div class="card-content h-48">
            <canvas id="trend-chart"></canvas>
          </div>
        </div>
        <div class="card p-6">
          <div class="card-header mb-4">
            <div class="card-title">Sessions by Subject</div>
            <div class="card-description">Time distribution</div>
          </div>
          <div class="card-content h-64">
            <canvas id="subject-chart"></canvas>
          </div>
        </div>
        <div class="card p-6 lg:col-span-2">
          <div class="card-header mb-4">
            <div class="card-title">Quality Distribution</div>
            <div class="card-description">Session quality ratings</div>
          </div>
          <div class="card-content">
            <div class="space-y-3">
              ${[
                { label: '1-4 (Struggling)', range: [1, 4] },
                { label: '5-6 (Fair)', range: [5, 6] },
                { label: '7-8 (Good)', range: [7, 8] },
                { label: '9-10 (Excellent)', range: [9, 10] },
              ]
                .map(({ label, range }) => {
                  const count = sessions.filter(s => {
                    const q = s.quality || 5;
                    return q >= range[0] && q <= range[1];
                  }).length;
                  const percent = sessions.length > 0 ? Math.round((count / sessions.length) * 100) : 0;
                  return `
                    <div class="flex items-center gap-3">
                      <span class="text-sm text-[var(--color-muted)] w-20">${label}</span>
                      <div class="flex-1 h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
                        <div class="h-full ${count > 0 ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-border)]/50'}" style="width: ${percent}%"></div>
                      </div>
                      <span class="text-sm font-medium text-[var(--color-text)] w-8">${count}</span>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </div>
        </div>
        <div class="card p-6 lg:col-span-2">
          <div class="card-header mb-4">
            <div class="card-title">Subject Breakdown</div>
            <div class="card-description">Minutes by subject</div>
          </div>
          <div class="card-content space-y-3">
            ${Object.entries(subjectMinutes)
              .sort(([, a], [, b]) => b - a)
              .map(([subject, minutes]) => {
                const percent = totalMinutes > 0 ? Math.round((minutes / totalMinutes) * 100) : 0;
                return `
                  <div class="flex items-center gap-3">
                    <span class="text-sm text-[var(--color-muted)] w-24">${subject}</span>
                    <div class="flex-1 h-2 rounded-full bg-[var(--color-border)] overflow-hidden">
                      <div class="h-full bg-[var(--color-accent)]" style="width: ${percent}%"></div>
                    </div>
                    <span class="text-sm font-medium text-[var(--color-text)] w-10 text-right">${minutes}m</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;

    // Render charts
    const trendCtx = document.getElementById('trend-chart') as HTMLCanvasElement | null;
    const subjectCtx = document.getElementById('subject-chart') as HTMLCanvasElement | null;
    if (trendCtx && typeof Chart !== 'undefined') {
      const daily: Record<string, number> = {};
      sessions.forEach(s => {
        const day = new Date(s.startedAt).toISOString().slice(0, 10);
        daily[day] = (daily[day] || 0) + (s.actualMinutes || s.plannedMinutes || 0);
      });
      const labels = Object.keys(daily).sort();
      new Chart(trendCtx.getContext('2d')!, {
        type: 'line',
        data: {
          labels,
          datasets: [{
            label: 'Minutes',
            data: labels.map(l => daily[l]),
            borderColor: 'var(--color-accent)',
            backgroundColor: 'rgba(15, 118, 110, 0.1)',
            tension: 0.3,
            fill: true,
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: { y: { beginAtZero: true, title: { display: true, text: 'Minutes' } } },
        },
      });
    }
    if (subjectCtx && typeof Chart !== 'undefined') {
      const subjLabels = Object.keys(subjectMinutes);
      new Chart(subjectCtx.getContext('2d')!, {
        type: 'doughnut',
        data: {
          labels: subjLabels,
          datasets: [{
            data: subjLabels.map(l => subjectMinutes[l]),
            backgroundColor: ['#0f766e', '#14b8a6', '#0891b2', '#0d9488', '#0f172a'],
          }],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom' } },
        },
      });
    }
  }

  function renderHeatmapPanel(): void {
    panels.heatmap.innerHTML = `
      <div class="card p-6 space-y-4">
        <div class="card-header pb-2">
          <div class="card-title">Activity Heatmap</div>
          <div class="card-description">Daily study activity over the past year</div>
        </div>
        <div class="card-content">
          <div id="heatmap-container" class="font-mono text-xs overflow-x-auto pb-2"></div>
        </div>
      </div>
    `;
    renderHeatmap();
  }

  function renderHeatmap(): void {
    const containerEl = document.getElementById('heatmap-container')!;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startDate = new Date(today);
    startDate.setDate(startDate.getDate() - 364);

    const sessions = state.getState().sessions;
    const dailyMinutes: Record<string, number> = {};
    sessions.forEach(s => {
      const day = new Date(s.startedAt);
      day.setHours(0, 0, 0, 0);
      const key = day.toISOString().slice(0, 10);
      dailyMinutes[key] = (dailyMinutes[key] || 0) + (s.actualMinutes || s.plannedMinutes || 0);
    });

    const maxMinutes = Math.max(...Object.values(dailyMinutes), 1);
    const weeks = Math.ceil((today.getTime() - startDate.getTime()) / (7 * 86400000)) + 1;
    let html = '<div class="flex gap-1 overflow-x-auto pb-2">';

    for (let w = 0; w < weeks; w++) {
      html += '<div class="flex flex-col gap-1">';
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDate);
        date.setDate(date.getDate() + w * 7 + d);
        const key = date.toISOString().slice(0, 10);
        const minutes = dailyMinutes[key] || 0;
        const intensity = minutes > 0 ? Math.min(4, Math.ceil((minutes / maxMinutes) * 4)) : 0;
        const isFuture = date > today;
        const colors = ['var(--color-border)', '#99f6e4', '#2dd4bf', '#0f766e', '#115e59'];
        html += `<div class="w-3 h-3 rounded-sm ${isFuture ? 'opacity-30' : ''}" style="background: ${colors[intensity]}" title="${date.toLocaleDateString()}: ${minutes}m"></div>`;
      }
      html += '</div>';
    }
    html += '</div>';
    containerEl.innerHTML = html;
  }

  function renderPredictionsPanel(): void {
    const { sessions, goals, flashcards } = state.getState();

    const subjectStats: Record<string, { qualitySum: number; count: number; flashcardAvg: number }> = {};
    sessions.forEach(s => {
      if (!subjectStats[s.subject]) subjectStats[s.subject] = { qualitySum: 0, count: 0, flashcardAvg: 0 };
      subjectStats[s.subject].qualitySum += s.quality || 5;
      subjectStats[s.subject].count += 1;
    });
    flashcards.forEach(f => {
      const subj = f.subject || 'General';
      if (!subjectStats[subj]) subjectStats[subj] = { qualitySum: 0, count: 0, flashcardAvg: 0 };
      subjectStats[subj].flashcardAvg = ((f.ease || 1.3) - 1.3) / 2.7 * 10;
    });

    const goalsBySubject: Record<string, number> = {};
    goals.forEach(g => { goalsBySubject[g.subject] = g.progress; });

    const entries = Object.entries(subjectStats)
      .map(([subject, stats]) => {
        const avgQuality = stats.count > 0 ? stats.qualitySum / stats.count : 5;
        const cardQuality = stats.flashcardAvg || 0;
        const predicted = Math.round((avgQuality * 0.6 + cardQuality * 0.4) * 10);
        const confidence = Math.min(90, Math.max(30, stats.count * 8 + (stats.flashcardAvg > 0 ? 20 : 0)));
        const materialProgress = goalsBySubject[subject] ?? Math.min(100, Math.round((stats.count / 20) * 100));
        const daysUntilExam = Math.max(1, Math.ceil((100 - materialProgress) / 5));
        return { subject, predicted, confidence, materialProgress, daysUntilExam };
      })
      .sort((a, b) => b.predicted - a.predicted)
      .slice(0, 4);

    const renderEntry = (e: { subject: string; predicted: number; confidence: number; materialProgress: number; daysUntilExam: number }) => `
      <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] flex items-center justify-between">
        <div>
          <p class="font-bold text-base text-[var(--color-text)]">${e.subject}</p>
          <p class="text-xs text-[var(--color-muted)]">Exam in ${e.daysUntilExam} days · ${e.materialProgress}% of material completed</p>
        </div>
        <div class="text-right">
          <p class="text-3xl font-extrabold text-[var(--color-accent)]">${e.predicted}%</p>
          <p class="text-[10px] text-[var(--color-muted)]">±${100 - e.confidence}% confidence band</p>
        </div>
      </div>
    `;

    panels.predictions.innerHTML = `
      <div class="card p-6 space-y-4">
        <div class="card-header pb-2">
          <div class="card-title">Exam Predictions</div>
          <div class="card-description">Score estimates based on your session quality and flashcard performance</div>
        </div>
        <div class="card-content space-y-4">
          ${entries.length > 0 ? entries.map(renderEntry).join('') : '<p class="text-[var(--color-muted)] text-sm text-center">No study data yet. Complete some sessions to see predictions.</p>'}
        </div>
      </div>
    `;
  }

  function renderInsightsPanel(): void {
    const { sessions, flashcards } = state.getState();

    const insights: Array<{ title: string; body: string; type: 'success' | 'warning' | 'info'; icon: string }> = [];

    // Best study time of day
    if (sessions.length > 0) {
      const hourCounts: Record<number, number> = {};
      sessions.forEach(s => {
        const h = new Date(s.startedAt).getHours();
        hourCounts[h] = (hourCounts[h] || 0) + 1;
      });
      const bestHour = Object.entries(hourCounts).sort(([, a], [, b]) => b - a)[0];
      if (bestHour) {
        const h = parseInt(bestHour[0]);
        const period = h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
        insights.push({
          title: 'Your Best Study Time',
          body: `You study most often in the ${period} (${bestHour[0]}:00). Consider scheduling your hardest subjects during this window.`,
          type: 'info',
          icon: 'clock',
        });
      }
    }

    // Subject needing most attention
    const subjectQuality: Record<string, { sum: number; count: number }> = {};
    sessions.forEach(s => {
      if (!subjectQuality[s.subject]) subjectQuality[s.subject] = { sum: 0, count: 0 };
      subjectQuality[s.subject].sum += s.quality || 5;
      subjectQuality[s.subject].count += 1;
    })
    const worstSubject = Object.entries(subjectQuality)
      .map(([subj, stats]) => ({ subj, avg: stats.sum / stats.count }))
      .sort((a, b) => a.avg - b.avg)[0];
    if (worstSubject && worstSubject.avg < 7) {
      insights.push({
        title: `${worstSubject.subj} Needs Attention`,
        body: `Your average session quality in ${worstSubject.subj} is ${worstSubject.avg.toFixed(1)}/10. Review flashcards and notes for this subject this week.`,
        type: 'warning',
        icon: 'alert-triangle',
      });
    }

    // Flashcard retention
    if (flashcards.length > 0) {
      const avgEase = flashcards.reduce((sum, f) => sum + (f.ease || 1.3), 0) / flashcards.length;
      const retention = Math.round(((avgEase - 1.3) / 2.7) * 100);
      insights.push({
        title: 'Flashcard Retention',
        body: `Your average flashcard retention is ${retention}%. ${retention > 70 ? 'Great job!' : 'Consider shorter, more frequent review sessions.'}`,
        type: retention > 70 ? 'success' : 'info',
        icon: 'layers',
      });
    }

    // Streak
    if (sessions.length > 0) {
      const dates = [...new Set(sessions.map(s => new Date(s.startedAt).toISOString().slice(0, 10)))].sort();
      let streak = 0;
      const today = new Date().toISOString().slice(0, 10);
      for (let i = dates.length - 1; i >= 0; i--) {
        const d = new Date(dates[i]);
        d.setDate(d.getDate() + (dates.length - 1 - i));
        if (d.toISOString().slice(0, 10) <= today) streak++;
        else break;
      }
      if (streak > 0) {
        insights.push({
          title: 'Study Streak',
          body: `${streak}-day study streak. Keep it going!`,
          type: streak >= 3 ? 'success' : 'info',
          icon: 'flame',
        });
      }
    }

    const renderInsight = (ins: { title: string; body: string; type: 'success' | 'warning' | 'info'; icon: string }) => {
      const color = ins.type === 'success' ? 'var(--color-success)' : ins.type === 'warning' ? 'var(--color-warning)' : 'var(--color-accent)';
      return `
        <div class="card p-5 border-l-4 border-[${color}] bg-[var(--color-panel)]">
          <div class="flex items-start gap-3">
            <i data-lucide="${ins.icon}" class="w-6 h-6 text-[${color}] shrink-0"></i>
            <div>
              <p class="font-bold text-sm text-[var(--color-text)]">${ins.title}</p>
              <p class="text-xs text-[var(--color-muted)] mt-1">${ins.body}</p>
            </div>
          </div>
        </div>
      `;
    };

    panels.insights.innerHTML = `
      <div class="space-y-4">
        ${insights.length > 0 ? insights.map(renderInsight).join('') : '<p class="text-[var(--color-muted)] text-sm text-center">No insights yet. Keep studying to get personalized insights.</p>'}
      </div>
    `;
  }

  render();
  return container;
}
