import { state } from '../../core/state.js';
import { Input, Select } from '../../ui/components/Input.js';
import { Tabs } from '../../ui/components/Tabs.js';
import { LEARN_MODES } from '../../core/config.js';
import { toastSuccess, toastError } from '../../ui/components/Toast.js';
import { createIcons } from '../../ui/icons.js';
import { questionBank } from '../../services/questionBank.js';
import type { Flashcard, QuizQuestion } from '../../core/types.js';

export function learnFeature(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'space-y-6 animate-fade-in h-full';
  container.id = 'learn-feature';

  container.innerHTML = `
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-[var(--color-text)]">Learn</h1>
        <p class="text-[var(--color-muted)]">Study modes: Flashcards, Quiz, Recall, Mock Tests, AI Tutor</p>
      </div>
    </div>

    <div id="learn-mode-tabs"></div>
    <div id="cards-panel" class="hidden overflow-y-auto"></div>
    <div id="quiz-panel" class="hidden overflow-y-auto"></div>
    <div id="recall-panel" class="hidden overflow-y-auto"></div>
    <div id="mock-panel" class="hidden overflow-y-auto"></div>
    <div id="tutor-panel" class="hidden overflow-y-auto"></div>
  `;

  const modeTabs = container.querySelector('#learn-mode-tabs') as HTMLDivElement;
  const panels = {
    cards: container.querySelector('#cards-panel') as HTMLDivElement,
    quiz: container.querySelector('#quiz-panel') as HTMLDivElement,
    recall: container.querySelector('#recall-panel') as HTMLDivElement,
    mock: container.querySelector('#mock-panel') as HTMLDivElement,
    tutor: container.querySelector('#tutor-panel') as HTMLDivElement,
  };

  let currentCardIndex = 0;
  let isAnswerRevealed = false;
  let isInterleaved = false;
  let interleavedIds: string[] = [];

  function render(): void {
    const tabsEl = Tabs({
      tabs: LEARN_MODES.map(m => ({ id: m.id, label: m.label, icon: m.icon })),
      activeTab: state.getState().currentLearnMode,
      onChange: (mode) => switchMode(mode as any),
      variant: 'segmented',
    });
    modeTabs.innerHTML = '';
    modeTabs.appendChild(tabsEl);

    renderCardsPanel();
    renderQuizPanel();
    renderRecallPanel();
    renderMockPanel();
    renderTutorPanel();

    switchMode(state.getState().currentLearnMode);
    createIcons();
  }

  function switchMode(mode: string): void {
    Object.entries(panels).forEach(([key, panel]) => {
      panel.classList.toggle('hidden', key !== mode);
    });
    state.setCurrentLearnMode(mode as any);
  }

  let selectedDeckId: string = '';

  function getActiveCards(): Flashcard[] {
    const allCards = state.getState().flashcards;
    const now = Date.now();
    let deckCards: Flashcard[];
    if (!isInterleaved) {
      deckCards = selectedDeckId ? allCards.filter(c => c.deckId === selectedDeckId) : allCards;
    } else {
      if (interleavedIds.length === 0) {
        const bySubject = new Map<string, Flashcard[]>();
        allCards.forEach(c => {
          const list = bySubject.get(c.subject) || [];
          list.push(c);
          bySubject.set(c.subject, list);
        });
        const queues = Array.from(bySubject.values());
        const result: Flashcard[] = [];
        let added = true;
        while (added) {
          added = false;
          for (const q of queues) {
            if (q.length > 0) { result.push(q.shift()!); added = true; }
          }
        }
        interleavedIds = result.map(c => c.id);
      }
      deckCards = interleavedIds.map(id => allCards.find(c => c.id === id)).filter((c): c is Flashcard => !!c);
    }

    const due = deckCards.filter(c => c.dueDate <= now).sort((a, b) => a.dueDate - b.dueDate);
    const upcoming = deckCards.filter(c => c.dueDate > now).sort((a, b) => a.dueDate - b.dueDate);
    return [...due, ...upcoming];
  }

  function getDueCardCount(): number {
    const allCards = state.getState().flashcards;
    let deckCards: Flashcard[];
    if (!isInterleaved) {
      deckCards = selectedDeckId ? allCards.filter(c => c.deckId === selectedDeckId) : allCards;
    } else {
      deckCards = interleavedIds.length > 0
        ? interleavedIds.map(id => allCards.find(c => c.id === id)).filter((c): c is Flashcard => !!c)
        : allCards;
    }
    return deckCards.filter(c => c.dueDate <= Date.now()).length;
  }

  function renderCardsPanel(): void {
    const decks = state.getState().decks;
    if (!selectedDeckId && decks.length > 0) {
      selectedDeckId = decks[0].id;
    }

    const cards = getActiveCards();
    const dueCount = getDueCardCount();
    const currentCard: Flashcard | undefined = cards[currentCardIndex];
    const cal = state.getCalibrationStats();

    panels.cards.innerHTML = `
      <div class="card p-6 space-y-4">
        <div class="card-header flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[var(--color-border)] pb-4">
          <div>
            <div class="card-title">Flashcards & Decks</div>
            <div class="card-description">
              ${dueCount > 0
                ? `${dueCount} card${dueCount === 1 ? '' : 's'} due for review`
                : 'No cards due — great job!'
              } | ${cards.length - dueCount} upcoming
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="deck-select" class="px-3 py-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)] ${isInterleaved ? 'opacity-50 pointer-events-none' : ''}">
              ${decks.map(d => `<option value="${d.id}" ${d.id === selectedDeckId ? 'selected' : ''}>${d.name} (${d.subject})</option>`).join('')}
            </select>
            <button id="interleave-btn" class="${isInterleaved ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}" title="Mix cards from all subjects round-robin (proven to improve long-term retention)"><i data-lucide="shuffle" class="w-4 h-4 mr-1"></i>${isInterleaved ? 'Interleaved' : 'Interleave'}</button>
            <button id="new-deck-btn" class="btn-secondary btn-sm"><i data-lucide="folder-plus" class="w-4 h-4 mr-1"></i>New Deck</button>
            <button id="add-card-btn" class="btn-primary btn-sm"><i data-lucide="plus" class="w-4 h-4 mr-1"></i>Add Card</button>
            <button id="import-cards-btn" class="btn-secondary btn-sm" title="Import flashcards from CSV (question,answer,subject,tags)"><i data-lucide="upload" class="w-4 h-4 mr-1"></i>Import CSV</button>
            ${currentCard ? `<button id="delete-card-btn" class="btn-danger btn-sm" title="Delete Card"><i data-lucide="trash-2" class="w-4 h-4 mr-1"></i>Delete</button>` : ''}
          </div>
        </div>

        ${cal.sampleSize > 0 ? `
        <div class="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] text-xs">
          <span class="text-[var(--color-muted)]">Metacognitive calibration (${cal.sampleSize} samples):</span>
          <span class="font-semibold ${cal.gap > 15 ? 'text-amber-500' : cal.gap < -15 ? 'text-blue-500' : 'text-emerald-500'}">${cal.label}</span>
          <span class="text-[var(--color-muted)]">Confidence ${Math.round(cal.avgConfidence)}% vs Accuracy ${Math.round(cal.accuracy)}% (gap ${cal.gap > 0 ? '+' : ''}${Math.round(cal.gap)})</span>
        </div>` : ''}

        <div class="card-content flex flex-col items-center justify-center min-h-[320px]">
          ${cards.length === 0
            ? `
            <div class="text-center py-8" id="no-cards-state">
              <i data-lucide="layers" class="w-16 h-16 mx-auto mb-4 text-[var(--color-muted)] opacity-50"></i>
              <p class="text-[var(--color-muted)] font-medium">No cards in this deck.</p>
              <button id="add-card-inner-btn" class="btn-primary mt-4" data-lucide="plus">Create First Card</button>
            </div>`
            : dueCount === 0
            ? `
            <div class="text-center py-8" id="no-due-cards-state">
              <i data-lucide="check-circle" class="w-16 h-16 mx-auto mb-4 text-emerald-500 opacity-70"></i>
              <p class="text-[var(--color-muted)] font-medium">No cards due for review right now.</p>
              <p class="text-xs text-[var(--color-muted)] mb-4">${cards.length} card${cards.length === 1 ? '' : 's'} scheduled for later.</p>
              <button id="add-card-inner-btn" class="btn-primary mt-4" data-lucide="plus">Add a Card</button>
            </div>`
            : `
            <div class="w-full max-w-md text-center space-y-4">
              <div class="text-xs text-[var(--color-muted)] flex justify-between items-center">
                <span>Card ${currentCardIndex + 1} of ${dueCount}</span>
                <span class="px-2 py-0.5 rounded bg-[var(--color-accent-soft)] text-[var(--color-accent)] font-semibold">${currentCard.subject}</span>
              </div>
              <div class="aspect-[4/3] bg-[var(--color-panel)] border-2 border-[var(--color-border)] hover:border-[var(--color-accent)] transition-all rounded-2xl p-6 flex flex-col items-center justify-center cursor-pointer shadow-md" id="flashcard">
                <div class="text-lg font-bold text-[var(--color-text)] mb-4">${currentCard.question}</div>
                ${isAnswerRevealed ? `<div class="text-sm text-[var(--color-muted)] mt-4">${currentCard.answer}</div>` : ''}
              </div>
              <div class="flex gap-2">
                ${!isAnswerRevealed ? `
                  <button id="reveal-btn" class="btn-secondary flex-1" data-lucide="eye">Reveal Answer</button>
                ` : `
                  <div class="flex gap-2">
                    <button id="rate-1" class="btn-danger flex-1 btn-sm" data-rating="1">Again</button>
                    <button id="rate-3" class="btn-secondary flex-1 btn-sm" data-rating="3">Hard</button>
                    <button id="rate-5" class="btn-primary flex-1 btn-sm" data-rating="5">Easy</button>
                  </div>
                `}
              </div>
            </div>
          `}
        </div>
      </div>
    `;

    container.querySelector('#deck-select')?.addEventListener('change', (e) => {
      selectedDeckId = (e.target as HTMLSelectElement).value;
      currentCardIndex = 0;
      renderCardsPanel();
    });

    container.querySelector('#interleave-btn')?.addEventListener('click', () => {
      isInterleaved = !isInterleaved;
      interleavedIds = [];
      currentCardIndex = 0;
      renderCardsPanel();
    });

    container.querySelector('#new-deck-btn')?.addEventListener('click', () => openNewDeckModal());
    container.querySelector('#add-card-btn')?.addEventListener('click', () => openNewCardModal());
    container.querySelector('#add-card-inner-btn')?.addEventListener('click', () => openNewCardModal());
    container.querySelector('#import-cards-btn')?.addEventListener('click', () => openImportCardsModal());

    const revealBtn = container.querySelector('#reveal-btn');
    if (revealBtn && !isAnswerRevealed) {
      revealBtn.addEventListener('click', () => {
        isAnswerRevealed = true;
        renderCardsPanel();
      });
    }

    const deleteBtn = container.querySelector('#delete-card-btn');
    if (deleteBtn && currentCard) {
      deleteBtn.addEventListener('click', () => {
        if (confirm('Delete this flashcard?')) {
          state.deleteFlashcard(currentCard.id);
          if (currentCardIndex >= cards.length - 1) currentCardIndex = Math.max(0, cards.length - 2);
          renderCardsPanel();
        }
      });
    }

    [1, 3, 5].forEach(rating => {
      const btn = container.querySelector(`#rate-${rating}`);
      if (btn) {
        btn.addEventListener('click', () => {
          state.reviewFlashcard(currentCard!.id, rating);
          currentCardIndex++;
          isAnswerRevealed = false;
          renderCardsPanel();
        });
      }
    });

    // Keyboard shortcuts for flashcard review (added once)
    if (!(container as any).__learnKeysBound) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (!document.getElementById('cards-panel')?.classList.contains('hidden')) {
          if (!isAnswerRevealed && (e.key === 'r' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            (container.querySelector('#reveal-btn') as HTMLElement)?.click();
          } else if (isAnswerRevealed && e.key >= '1' && e.key <= '5' && ['1', '3', '5'].includes(e.key)) {
            e.preventDefault();
            const rating = parseInt(e.key);
            const btn = container.querySelector(`#rate-${rating}`);
            if (btn) {
              state.reviewFlashcard(currentCard!.id, rating);
              currentCardIndex++;
              isAnswerRevealed = false;
              renderCardsPanel();
            }
          }
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      (container as any).__learnKeysBound = true;
    }

    createIcons();
  }

  function openNewDeckModal(): void {
    const modalContainer = document.createElement('div');
    modalContainer.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
        <div class="w-full max-w-md p-6 rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-2xl space-y-4">
          <h3 class="font-bold text-lg text-[var(--color-text)]">Create New Deck</h3>
          <form id="deck-form" class="space-y-4">
            ${Input({ label: 'Deck Name', placeholder: 'e.g., Organic Chemistry Reactions', required: true, id: 'deck-name' })}
            ${Input({ label: 'Subject', placeholder: 'e.g., Chemistry', required: true, id: 'deck-subject' })}
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="close-deck-modal" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary">Create Deck</button>
            </div>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(modalContainer);
    createIcons();

    modalContainer.querySelector('#close-deck-modal')?.addEventListener('click', () => modalContainer.remove());
    modalContainer.querySelector('#deck-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = (modalContainer.querySelector('#deck-name') as HTMLInputElement).value;
      const subject = (modalContainer.querySelector('#deck-subject') as HTMLInputElement).value;
      const deck = state.addDeck(name, subject);
      selectedDeckId = deck.id;
      toastSuccess('Deck created!');
      modalContainer.remove();
      renderCardsPanel();
    });
  }

  function openNewCardModal(): void {
    const modalContainer = document.createElement('div');
    const decks = state.getState().decks;
    modalContainer.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
        <div class="w-full max-w-md p-6 rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-2xl space-y-4">
          <h3 class="font-bold text-lg text-[var(--color-text)]">Add New Flashcard</h3>
          <form id="card-form" class="space-y-4">
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Deck</label>
            <select id="card-deck-id" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
              ${decks.map(d => `<option value="${d.id}">${d.name}</option>`).join('')}
            </select>
            ${Input({ label: 'Question', placeholder: 'e.g., What is the derivative of x²?', required: true, id: 'card-q' })}
            ${Input({ label: 'Answer', placeholder: 'e.g., 2x', required: true, id: 'card-a' })}
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="close-card-modal" class="btn-secondary">Cancel</button>
              <button type="submit" class="btn-primary">Add Card</button>
            </div>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(modalContainer);
    createIcons();

    modalContainer.querySelector('#close-card-modal')?.addEventListener('click', () => modalContainer.remove());
    modalContainer.querySelector('#card-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const deckId = (modalContainer.querySelector('#card-deck-id') as HTMLSelectElement).value;
      const question = (modalContainer.querySelector('#card-q') as HTMLInputElement).value;
      const answer = (modalContainer.querySelector('#card-a') as HTMLInputElement).value;
      const deck = decks.find(d => d.id === deckId);

      state.addFlashcard({
        deckId,
        question,
        answer,
        subject: deck ? deck.subject : 'General',
        type: 'basic',
        tags: [deck ? deck.subject.toLowerCase() : 'flashcard'],
      });

      toastSuccess('Flashcard added!');
      modalContainer.remove();
      renderCardsPanel();
    });
  }

  function openImportCardsModal(): void {
    const decks = state.getState().decks;
    const modalContainer = document.createElement('div');
    modalContainer.innerHTML = `
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
        <div class="w-full max-w-md p-6 rounded-2xl bg-[var(--color-card)] border border-[var(--color-border)] shadow-2xl space-y-4">
          <h3 class="font-bold text-lg text-[var(--color-text)]">Import Flashcards from CSV</h3>
          <p class="text-xs text-[var(--color-muted)]">CSV format: question,answer,subject,tags (tags comma-separated)</p>
          <form id="import-form" class="space-y-4">
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">Deck</label>
            <select id="import-deck-id" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]">
              ${decks.map(d => `<option value="${d.id}">${d.name}</option>`).join('')}
              <option value="new">Create New Deck</option>
            </select>
            <label class="block text-sm font-medium text-[var(--color-text)] mb-1.5">CSV File</label>
            <input type="file" id="import-file" accept=".csv" class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] p-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
            <div id="import-preview" class="hidden p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] text-xs text-[var(--color-muted)]"></div>
            <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="close-import-modal" class="btn-secondary">Cancel</button>
              <button type="submit" id="import-submit-btn" class="btn-primary" disabled>Import Cards</button>
            </div>
          </form>
        </div>
      </div>
    `;
    document.body.appendChild(modalContainer);
    createIcons();

    let parsedCards: Array<{ question: string; answer: string; subject: string; tags: string[] }> = [];
    let selectedDeckId = decks.length > 0 ? decks[0].id : '';

    modalContainer.querySelector('#close-import-modal')?.addEventListener('click', () => modalContainer.remove());

    modalContainer.querySelector('#import-deck-id')?.addEventListener('change', (e) => {
      selectedDeckId = (e.target as HTMLSelectElement).value;
    });

    modalContainer.querySelector('#import-file')?.addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const text = ev.target?.result as string;
        const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length === 0) return;
        const header = lines[0].split(',').map(h => h.trim().toLowerCase());
        const hasHeader = header.includes('question') || header.includes('q');
        const dataLines = hasHeader ? lines.slice(1) : lines;

        parsedCards = dataLines.map(line => {
          const parts = line.split(',');
          const question = parts[0]?.trim() || '';
          const answer = parts[1]?.trim() || '';
          const subject = parts[2]?.trim() || 'General';
          const tags = parts[3]?.trim() ? parts[3].split(';').map(t => t.trim()).filter(Boolean) : [subject.toLowerCase()];
          return { question, answer, subject, tags };
        }).filter(c => c.question && c.answer);

        const preview = modalContainer.querySelector('#import-preview') as HTMLDivElement;
        const submitBtn = modalContainer.querySelector('#import-submit-btn') as HTMLButtonElement;
        if (parsedCards.length > 0) {
          preview.classList.remove('hidden');
          preview.innerHTML = `<strong>Parsed ${parsedCards.length} card(s)</strong>\n${parsedCards.slice(0, 5).map(c => `• ${c.question} → ${c.answer}`).join('\n')}${parsedCards.length > 5 ? '\n...' : ''}`;
          submitBtn.disabled = false;
        } else {
          preview.classList.add('hidden');
          preview.innerHTML = '';
          submitBtn.disabled = true;
        }
      };
      reader.readAsText(file);
    });

    modalContainer.querySelector('#import-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      let deckId = selectedDeckId;
      if (deckId === 'new') {
        const name = prompt('New deck name:');
        if (!name) return;
        const subject = prompt('Subject:') || 'General';
        const deck = state.addDeck(name, subject);
        deckId = deck.id;
      }

      let imported = 0;
      parsedCards.forEach(c => {
        try {
          state.addFlashcard({
            deckId,
            question: c.question,
            answer: c.answer,
            subject: c.subject,
            type: 'basic',
            tags: c.tags,
          });
          imported++;
        } catch {
          // skip individual failures
        }
      });

      toastSuccess(`Imported ${imported} card(s) into deck!`);
      modalContainer.remove();
      renderCardsPanel();
    });
  }

  function renderQuizPanel(): void {
    panels.quiz.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="card-header">
          <div class="card-title">Quiz Generator</div>
          <div class="card-description">Generate interactive practice quizzes from the question bank</div>
        </div>
        <div class="card-content">
          <form id="quiz-form" class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Topic', placeholder: 'e.g., Photosynthesis or Integration', required: true, id: 'quiz-topic' })}
              ${Select({ label: 'Subject', options: [
                { value: 'Mathematics', label: 'Mathematics' },
                { value: 'Physics', label: 'Physics' },
                { value: 'Chemistry', label: 'Chemistry' },
                { value: 'Biology', label: 'Biology' },
                { value: 'Computer Science', label: 'Computer Science' },
                { value: 'History', label: 'History' },
                { value: 'Literature', label: 'Literature' },
              ], id: 'quiz-subject' })}
            </div>
            <button type="submit" class="btn-primary w-full" data-lucide="help-circle">Start Interactive Quiz</button>
          </form>

          <div id="quiz-area" class="mt-6 hidden space-y-6"></div>
        </div>
      </div>
    `;

    const form = panels.quiz.querySelector('#quiz-form') as HTMLFormElement;
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const topic = (form.querySelector('#quiz-topic') as HTMLInputElement).value;
      const subject = (form.querySelector('#quiz-subject') as HTMLSelectElement).value;

      const quizArea = panels.quiz.querySelector('#quiz-area') as HTMLDivElement;
      quizArea.classList.remove('hidden');

      let questions: QuizQuestion[];
      try {
        questions = await questionBank.getQuestions({ subject, topic, limit: 10 });
      } catch {
        toastError('Failed to load questions. Using offline questions.');
        questions = questionBank['getBuiltInStarterQuestions'](subject, 'medium', 10);
      }

      if (questions.length === 0) {
        quizArea.innerHTML = `<p class="text-[var(--color-muted)] text-sm text-center">No questions available for ${subject}. Try importing from the question bank.</p>`;
        return;
      }

      try {
        state.addQuiz({
          subject,
          topic,
          level: 'medium',
          type: 'multiple',
          questionCount: questions.length,
          questions,
        });
      } catch {
        // quiz save is non-critical
      }

      quizArea.innerHTML = `
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-6">
          <h3 class="font-bold text-lg text-[var(--color-text)]">${subject}: ${topic} Quiz</h3>
          ${questions.map((q, qIndex) => `
            <div class="space-y-2">
              <p class="font-semibold text-sm text-[var(--color-text)]">${qIndex + 1}. ${q.question}</p>
              <div class="space-y-1 pl-2">
                ${(q.options || []).map((opt, optIndex) => `
                  <label class="flex items-center gap-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer">
                    <input type="radio" name="q-${q.id}" value="${optIndex}" class="accent-[var(--color-accent)]" />
                    <span>${opt}</span>
                  </label>
                `).join('')}
              </div>
              <div class="flex items-center gap-2 pl-2">
                <span class="text-[10px] uppercase tracking-wider text-[var(--color-muted)]">Confidence:</span>
                <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="conf-${q.id}" value="30" class="accent-[var(--color-accent)]" /> Guessed</label>
                <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="conf-${q.id}" value="60" class="accent-[var(--color-accent)]" /> Fairly Sure</label>
                <label class="flex items-center gap-1 text-xs text-[var(--color-muted)] cursor-pointer"><input type="radio" name="conf-${q.id}" value="90" class="accent-[var(--color-accent)]" /> Sure</label>
              </div>
            </div>
          `).join('')}
          <button id="submit-quiz-btn" class="btn-primary w-full">Submit Quiz</button>
        </div>
      `;

      quizArea.querySelector('#submit-quiz-btn')?.addEventListener('click', () => {
        let score = 0;
        questions.forEach(q => {
          const selected = quizArea.querySelector(`input[name="q-${q.id}"]:checked`) as HTMLInputElement;
          const correctAnswer = typeof q.correctAnswer === 'number' ? q.correctAnswer : -1;
          const isCorrect = selected && parseInt(selected.value) === correctAnswer;
          if (isCorrect) score++;
          const confRadio = quizArea.querySelector(`input[name="conf-${q.id}"]:checked`) as HTMLInputElement;
          const confidence = confRadio ? parseInt(confRadio.value) : 60;
          state.logCalibration('quiz', confidence, isCorrect);
        });

        const percentage = Math.round((score / questions.length) * 100);
        state.addXP(score * 15 + 10);
        toastSuccess(`Quiz Completed! Score: ${percentage}% (+${score * 15 + 10} XP)`);

        try {
          state.addQuizAttempt({
            quizId: 'quiz-' + Date.now(),
            subject,
            topic,
            userId: state.getState().user?.id || 'local-user',
            answers: questions.map(q => ({
              questionId: q.id,
              answer: '',
              isCorrect: false,
              timeSpent: 0,
            })),
            score,
            maxScore: questions.length,
            percentage,
            timeSpent: 0,
            completedAt: Date.now(),
          });
        } catch {
          // attempt save is non-critical
        }

        const cal = state.getCalibrationStats();
        quizArea.innerHTML = `
          <div class="card p-6 text-center">
            <div class="text-4xl font-bold text-[var(--color-accent)] mb-2">${percentage}%</div>
            <p class="text-[var(--color-muted)]">${score} of ${questions.length} correct</p>
            <p class="text-xs text-[var(--color-muted)] mt-2">Calibration: ${cal.label} (gap: ${Math.abs(cal.gap).toFixed(0)}%)</p>
            <button onclick="location.reload()" class="mt-4 btn-primary">Take Another Quiz</button>
          </div>
        `;
      });
    });
  }

  function renderRecallPanel(): void {
    panels.recall.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="card-header">
          <div class="card-title">Active Recall (Blurting)</div>
          <div class="card-description">Test memory by dumping everything you know on a topic</div>
        </div>
        <div class="card-content space-y-4">
          <form id="recall-form" class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Topic', placeholder: 'e.g., Cell Division or Newton Laws', required: true, id: 'recall-topic' })}
              ${Input({ label: 'Keywords to verify (comma-separated)', placeholder: 'mitosis, chromosomes, spindle', id: 'recall-keywords' })}
            </div>
            <button type="submit" class="btn-primary w-full">Start Recall Session</button>
          </form>

          <div id="recall-area" class="hidden space-y-4">
            <textarea id="recall-text" rows="8" class="w-full p-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)] text-sm text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" placeholder="Start typing everything you remember..."></textarea>
            <button id="score-recall-btn" class="btn-primary w-full">Score Recall</button>
          </div>
          <div id="recall-score" class="hidden"></div>
        </div>
      </div>
    `;

    const form = panels.recall.querySelector('#recall-form') as HTMLFormElement;
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const topic = (form.querySelector('#recall-topic') as HTMLInputElement).value;
      const keywordsStr = (form.querySelector('#recall-keywords') as HTMLInputElement).value;

      const recallArea = panels.recall.querySelector('#recall-area') as HTMLDivElement;
      recallArea.classList.remove('hidden');
      form.classList.add('hidden');

      const recallText = recallArea.querySelector('#recall-text') as HTMLTextAreaElement;
      recallText.focus();

      recallArea.querySelector('#score-recall-btn')?.addEventListener('click', () => {
        const response = recallText.value;
        const keywords = keywordsStr.split(',').map(k => k.trim()).filter(Boolean);
        let matches = 0;
        keywords.forEach(k => {
          if (response.toLowerCase().includes(k.toLowerCase())) matches++;
        });
        const score = keywords.length > 0 ? Math.round((matches / keywords.length) * 100) : 0;

        const scoreEl = panels.recall.querySelector('#recall-score') as HTMLDivElement;
        scoreEl.classList.remove('hidden');
        scoreEl.innerHTML = `
          <div class="card p-4 text-center">
            <div class="text-4xl font-bold ${score >= 80 ? 'text-emerald-500' : score >= 50 ? 'text-amber-500' : 'text-rose-500'}">${score}%</div>
            <p class="text-[var(--color-muted)]">${matches} of ${keywords.length} keywords recalled</p>
          </div>
        `;

        try {
          state.addRecallSession({
            subject: topic,
            topic,
            keywords,
            response,
            score,
            feedback: score >= 80 ? 'Excellent recall!' : score >= 50 ? 'Good start, review the missed keywords.' : 'Needs more review.',
            timeSpent: 0,
          });
        } catch {
          // recall save is non-critical
        }
      });
    });

    createIcons();
  }

  function renderMockPanel(): void {
    panels.mock.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="card-header">
          <div class="card-title">Mock Tests</div>
          <div class="card-description">Full-length timed practice exams</div>
        </div>
        <div class="card-content space-y-4">
          <form id="mock-form" class="space-y-4">
            <div class="grid gap-4 sm:grid-cols-2">
              ${Input({ label: 'Topic', placeholder: 'e.g., Calculus Midterm', required: true, id: 'mock-topic' })}
              ${Select({ label: 'Subject', options: [
                { value: 'Mathematics', label: 'Mathematics' },
                { value: 'Physics', label: 'Physics' },
                { value: 'Chemistry', label: 'Chemistry' },
                { value: 'Biology', label: 'Biology' },
                { value: 'Computer Science', label: 'Computer Science' },
              ], id: 'mock-subject' })}
              ${Input({ label: 'Duration (minutes)', type: 'number', value: '30', required: true, id: 'mock-duration' })}
              ${Select({ label: 'Difficulty', options: [
                { value: 'easy', label: 'Easy' },
                { value: 'medium', label: 'Medium' },
                { value: 'hard', label: 'Hard' },
              ], id: 'mock-difficulty' })}
            </div>
            <button type="submit" class="btn-primary w-full" data-lucide="timer">Start Mock Test</button>
          </form>

          <div id="mock-area" class="mt-6 hidden space-y-6"></div>
        </div>
      </div>
    `;

    const form = panels.mock.querySelector('#mock-form') as HTMLFormElement;
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const topic = (form.querySelector('#mock-topic') as HTMLInputElement).value;
      const subject = (form.querySelector('#mock-subject') as HTMLSelectElement).value;
      const duration = parseInt((form.querySelector('#mock-duration') as HTMLInputElement).value) || 30;
      const difficulty = (form.querySelector('#mock-difficulty') as HTMLSelectElement).value as 'easy' | 'medium' | 'hard';

      const mockArea = panels.mock.querySelector('#mock-area') as HTMLDivElement;
      mockArea.classList.remove('hidden');

      let questions: QuizQuestion[];
      try {
        questions = await questionBank.getQuestions({ subject, topic, difficulty, limit: 20 });
      } catch {
        toastError('Failed to load questions. Using offline questions.');
        questions = questionBank['getBuiltInStarterQuestions'](subject, difficulty, 20);
      }

      if (questions.length === 0) {
        mockArea.innerHTML = `<p class="text-[var(--color-muted)] text-sm text-center">No questions available for ${subject}.</p>`;
        return;
      }

        try {
        state.addMockTest({
          subject,
          level: difficulty,
          questionCount: questions.length,
          duration,
          questions,
          answers: [],
          score: 0,
          maxScore: questions.length,
          percentage: 0,
          markedForReview: [],
          startedAt: Date.now(),
          status: 'in_progress',
        });
      } catch {
        // mock save is non-critical
      }

      let timeLeft = duration * 60;

      mockArea.innerHTML = `
        <div class="p-4 rounded-xl bg-[var(--color-panel)] border border-[var(--color-border)] space-y-6">
          <div class="flex justify-between items-center">
            <h3 class="font-bold text-lg text-[var(--color-text)]">${subject}: ${topic} Mock Test</h3>
            <div id="mock-timer" class="text-lg font-mono font-bold text-[var(--color-accent)]">${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, '0')}</div>
          </div>
          ${questions.map((q, qIndex) => `
            <div class="space-y-2 p-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
              <p class="font-semibold text-sm text-[var(--color-text)]">${qIndex + 1}. ${q.question}</p>
              <div class="space-y-1 pl-2">
                ${(q.options || []).map((opt, optIndex) => `
                  <label class="flex items-center gap-2 text-sm text-[var(--color-muted)] hover:text-[var(--color-text)] cursor-pointer">
                    <input type="radio" name="mq-${q.id}" value="${optIndex}" class="accent-[var(--color-accent)]" />
                    <span>${opt}</span>
                  </label>
                `).join('')}
              </div>
            </div>
          `).join('')}
          <button id="submit-mock-btn" class="btn-primary w-full">Submit Mock Test</button>
        </div>
      `;

      const timerInterval = setInterval(() => {
        timeLeft--;
        const tEl = mockArea.querySelector('#mock-timer');
        if (tEl) {
          tEl.textContent = `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, '0')}`;
        }
        if (timeLeft <= 0) {
          clearInterval(timerInterval);
          (mockArea.querySelector('#submit-mock-btn') as HTMLElement)?.click();
        }
      }, 1000);

      mockArea.querySelector('#submit-mock-btn')?.addEventListener('click', () => {
        clearInterval(timerInterval);
        let score = 0;
        questions.forEach(q => {
          const selected = mockArea.querySelector(`input[name="mq-${q.id}"]:checked`) as HTMLInputElement;
          const correctAnswer = typeof q.correctAnswer === 'number' ? q.correctAnswer : -1;
          if (selected && parseInt(selected.value) === correctAnswer) score++;
        });

        const percentage = Math.round((score / questions.length) * 100);
        state.addXP(score * 10 + 20);
        toastSuccess(`Mock Test Completed! Score: ${percentage}% (+${score * 10 + 20} XP)`);

        mockArea.innerHTML = `
          <div class="card p-6 text-center">
            <div class="text-4xl font-bold text-[var(--color-accent)] mb-2">${percentage}%</div>
            <p class="text-[var(--color-muted)]">${score} of ${questions.length} correct</p>
            <p class="text-xs text-[var(--color-muted)] mt-2">Duration: ${duration} min</p>
            <button onclick="location.reload()" class="mt-4 btn-primary">Take Another Mock</button>
          </div>
        `;
      });
    });

    createIcons();
  }

  function renderTutorPanel(): void {
    panels.tutor.innerHTML = `
      <div class="card p-6 space-y-6">
        <div class="card-header">
          <div class="card-title">AI Tutor</div>
          <div class="card-description">Ask questions about your notes and flashcards</div>
        </div>
        <div class="card-content space-y-4">
          <div class="h-96 overflow-y-auto border border-[var(--color-border)] rounded-xl bg-[var(--color-panel)] p-4 space-y-4" id="tutor-messages">
            <div class="flex gap-3">
              <div class="w-8 h-8 rounded-full bg-[var(--color-accent)] flex items-center justify-center text-white text-xs font-bold">AI</div>
              <p class="text-sm text-[var(--color-text)]">Ask me anything about your study material!</p>
            </div>
          </div>
          <div class="flex gap-2">
            <input id="tutor-input" type="text" placeholder="Ask a question..." class="flex-1 p-3 rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
            <button id="tutor-send" class="btn-primary px-6" data-lucide="send">Ask</button>
          </div>
        </div>
      </div>
    `;

    const sendBtn = panels.tutor.querySelector('#tutor-send');
    const inputEl = panels.tutor.querySelector('#tutor-input') as HTMLInputElement;
    const messagesEl = panels.tutor.querySelector('#tutor-messages') as HTMLDivElement;

    const addMessage = (text: string, role: 'user' | 'assistant') => {
      const div = document.createElement('div');
      div.className = `flex gap-3 ${role === 'user' ? 'flex-row-reverse' : ''}`;
      div.innerHTML = `
        ${role === 'user' ? `<p class="text-sm text-[var(--color-muted)]">${text}</p><div class="w-8 h-8 rounded-full bg-[var(--color-accent-soft)] flex items-center justify-center text-xs font-bold text-[var(--color-accent)]">U</div>` : `<div class="w-8 h-8 rounded-full bg-[var(--color-accent)] flex items-center justify-center text-white text-xs font-bold">AI</div><p class="text-sm text-[var(--color-text)]">${text}</p>`}
      `;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    };

    sendBtn?.addEventListener('click', async () => {
      const text = inputEl.value.trim();
      if (!text) return;
      addMessage(text, 'user');
      inputEl.value = '';

      try {
        const response = await fetch('https://api.example.com/tutor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: text }),
        });
        if (response.ok) {
          const data = await response.json();
          addMessage(data.reply || 'I could not generate a response.', 'assistant');
        } else {
          addMessage('Tutor service unavailable. Try again later.', 'assistant');
        }
      } catch {
        addMessage('Tutor service unavailable. Try again later.', 'assistant');
      }
    });

    inputEl?.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') (sendBtn as HTMLElement)?.click();
    });

    createIcons();
  }

  render();
  return container;
}
