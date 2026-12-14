import {gameVariant, sideName, variantAt} from '../src/game-variants.js';

const DEBOUNCE_MS = 180;
const CACHE_LIMIT = 48;
const LOAD_ANALYZER = async () => (await import('../src/janggi-analysis.js')).createJanggiAnalyzer();
const LOAD_REVIEW = async () => (await import('./variant-review.js')).reviewVariantGame;
const recordKey = game => JSON.stringify([game.id, gameVariant(game), game.ruleSet, game.setup, game.moves]);
const gradeLabels = {
  best:['★','최선의 수'],good:['✓','좋은 수'],inaccuracy:['?!','부정확한 수'],
  mistake:['?','실수'],blunder:['??','블런더'],win:['◆','승리 수'],forced:['!','유일수'],
  neutral:['·','평가 보류'],unavailable:['–','분석 불가'],
};
export const variantReviewGrade = grade => Object.hasOwn(gradeLabels, grade)?gradeLabels[grade]:gradeLabels.unavailable;

export function validateStudyLines(base, lines = []) {
  const validated = [];
  const starts = new Set();
  for (const line of lines) {
    const position = variantAt(base);
    const moves = [];
    for (const {uci} of line.moves ?? []) {
      try {
        moves.push({...position.move(uci), uci});
      } catch {
        break;
      }
    }
    if (!moves.length || starts.has(moves[0].uci)) continue;
    starts.add(moves[0].uci);
    validated.push({...line, moves});
  }
  return validated;
}

const moveLabel = move => sideName('janggi', move.color) + ' ' + move.san;

function scoreLabel(score) {
  if (!Number.isFinite(score?.value)) return '';
  if (score.type === 'mate') {
    const count = Math.abs(score.value);
    return score.value > 0 ? `${count}수 내 외통` : score.value < 0 ? `${count}수 내 외통 위협` : '외통';
  }
  if (score.type === 'cp') return `평가 ${score.value > 0 ? '+' : ''}${(score.value / 100).toFixed(2)}`;
  return '';
}

export function mountVariantStudy(section, {onPreview, onLayout, load = LOAD_ANALYZER} = {}) {
  const find = id => section.querySelector('#variant-study-' + id);
  const toggle = find('toggle'), content = find('content'), status = find('status');
  const candidates = find('candidates'), retry = find('retry'), preview = find('preview');
  const stepList = find('steps'), stepStatus = find('position'), previous = find('prev'), next = find('next');
  let base, key, enabled = false, engine, timer, job, shownLine, step = 0, reviewRunning = false;
  const cache = new Map();

  function abortJob() {
    clearTimeout(timer);
    timer = null;
    job?.abort();
    job = null;
  }

  function releaseEngine() {
    abortJob();
    engine?.dispose();
    engine = null;
  }

  function clearPreview() {
    if (!shownLine) return false;
    shownLine.control?.setAttribute('aria-pressed', 'false');
    shownLine = null;
    step = 0;
    preview.hidden = true;
    return true;
  }

  function update(nextBase) {
    if (!nextBase || base?.id !== nextBase.id) {
      releaseEngine();
      clearPreview();
      cache.clear();
      key = null;
      setExpanded(false);
    }
    if (!nextBase) {
      section.hidden = true;
      base = null;
      return;
    }
    section.hidden = false;
    const nextKey = recordKey(nextBase);
    if (key === nextKey) return;
    abortJob();
    clearPreview();
    base = nextBase;
    key = nextKey;
    if (enabled) schedule(DEBOUNCE_MS);
  }

  function setExpanded(expanded) {
    if (enabled === expanded && content.hidden === !expanded) return;
    enabled = expanded;
    content.hidden = !expanded;
    toggle.textContent = expanded ? '접기' : '추천 수 계산';
    toggle.setAttribute('aria-expanded', String(expanded));
    onLayout?.();
  }

  function button(text, className) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = className;
    control.textContent = text;
    return control;
  }

  function renderResult(data) {
    status.textContent = `${sideName('janggi', data.turn)} 차례 · ${data.engine || '엔진'}${data.depth > 0 ? ` · 깊이 ${data.depth}` : ''}`;
    candidates.replaceChildren(...data.lines.map((line, index) => {
      const move = moveLabel(line.moves[0]);
      const score = scoreLabel(line.score);
      const label = `${index + 1}. ${move}${score ? ' · ' + score : ''}`;
      const control = button(label, 'variant-candidate');
      control.setAttribute('aria-label', `${label} 예상 수순 보기`);
      control.setAttribute('aria-pressed', 'false');
      control.onclick = () => showLine(line, base.moves.length, '예상 수순', control);
      return control;
    }));
    candidates.hidden = false;
    onLayout?.();
  }

  function schedule(delay) {
    abortJob();
    retry.hidden = true;
    candidates.hidden = true;
    candidates.replaceChildren();
    const cached = cache.get(key);
    if (cached) {
      renderResult(cached);
      return;
    }
    if (reviewRunning) {
      status.textContent = '전체 대국 분석이 끝나면 추천 수 계산을 계속합니다.';
      onLayout?.();
      return;
    }
    if (!base.setup?.w || !base.setup?.b) {
      status.textContent = '상차림이 확정된 국면부터 분석할 수 있습니다.';
      onLayout?.();
      return;
    }
    const position = variantAt(base);
    if (position.outcome()) {
      status.textContent = '승부가 결정된 국면입니다. 이전 수에서 추천을 볼 수 있습니다.';
      onLayout?.();
      return;
    }
    const studyKey = key, studyBase = base, controller = new AbortController();
    job = controller;
    const active = () => job === controller && key === studyKey && enabled;
    status.textContent = '이 국면의 추천 수를 계산 중입니다…';
    onLayout?.();
    timer = setTimeout(async () => {
      timer = null;
      try {
        if (!engine) {
          const loaded = await load();
          if (!active()) {
            loaded.dispose();
            return;
          }
          engine = loaded;
        }
        const report = await engine.analyze({game:position, signal:controller.signal});
        if (!active()) return;
        const lines = validateStudyLines(studyBase, report.lines);
        if (!lines.length) throw new Error('이 국면에서 확인할 수 있는 추천 수를 찾지 못했습니다.');
        const data = {...report, lines, turn:position.turn()};
        cache.set(studyKey, data);
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
        renderResult(data);
      } catch (error) {
        if (!active()) return;
        status.textContent = error?.message || '추천 수를 불러오지 못했습니다.';
        retry.hidden = false;
        onLayout?.();
      } finally {
        if (job === controller) job = null;
      }
    }, delay);
  }

  function showStep(value) {
    if (!shownLine) return;
    const {line, label} = shownLine;
    step = Math.min(line.moves.length, Math.max(0, value));
    stepStatus.textContent = `${label} · ${step} / ${line.moves.length}`;
    previous.disabled = step === 0;
    next.disabled = step === line.moves.length;
    const selected = () => stepList.querySelector('[aria-current="step"]');
    const oldFocus = stepList.contains(document.activeElement);
    stepList.replaceChildren(...line.moves.map((move, index) => {
      const control = button(moveLabel(move), 'variant-step');
      control.setAttribute('aria-current', index + 1 === step ? 'step' : 'false');
      control.onclick = () => showStep(index + 1);
      return control;
    }));
    preview.hidden = false;
    if (oldFocus) selected()?.focus({preventScroll:true});
    const item = selected(), rail = stepList.getBoundingClientRect(), bounds = item?.getBoundingClientRect();
    if (bounds?.right > rail.right) stepList.scrollLeft += bounds.right - rail.right;
    else if (bounds?.left < rail.left) stepList.scrollLeft -= rail.left - bounds.left;
    else if (step === 0) stepList.scrollLeft = 0;
    onPreview?.();
    onLayout?.();
  }

  function showLine(line, prefixPly, label, control) {
    if (shownLine?.control === control) {
      endPreview();
      return;
    }
    clearPreview();
    shownLine = {line, prefixPly, label, control};
    control.setAttribute('aria-pressed', 'true');
    showStep(1);
    reveal(preview);
  }

  function showReviewLine({moves, prefixPly, label, control}) {
    if (!base || !moves?.length || prefixPly < 0 || prefixPly > base.moves.length) return;
    const line = validateStudyLines({...base, moves:base.moves.slice(0,prefixPly)}, [{moves}])[0];
    if (line) showLine(line, prefixPly, label, control);
  }

  function setReviewRunning(running) {
    if (running === reviewRunning) return;
    reviewRunning = running;
    if (running) {
      releaseEngine();
      if (shownLine && shownLine.label !== '예상 수순') endPreview();
    }
    if (enabled && !cache.has(key)) schedule(DEBOUNCE_MS);
  }

  function reveal(node) {
    requestAnimationFrame(() => {
      const rail = section.parentElement;
      if (rail.scrollHeight <= rail.clientHeight) return;
      const bounds = rail.getBoundingClientRect(), target = node.getBoundingClientRect();
      if (target.bottom > bounds.bottom) rail.scrollTop += target.bottom - bounds.bottom + 4;
      else if (target.top < bounds.top) rail.scrollTop -= bounds.top - target.top + 4;
    });
  }

  function endPreview({refresh = true} = {}) {
    const changed = clearPreview();
    if (changed && refresh) {
      onPreview?.();
      onLayout?.();
    }
  }

  toggle.onclick = () => {
    if (enabled) {
      releaseEngine();
      if (shownLine?.label === '예상 수순') endPreview();
      setExpanded(false);
    } else if (base) {
      setExpanded(true);
      schedule(0);
      reveal(status);
    }
  };
  retry.onclick = () => {
    releaseEngine();
    toggle.focus({preventScroll:true});
    schedule(0);
  };
  previous.onclick = () => showStep(step - 1);
  next.onclick = () => showStep(step + 1);
  preview.addEventListener('keydown', event => {
    if ((event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    showStep(step + (event.key === 'ArrowRight' ? 1 : -1));
  });
  find('return').onclick = () => {
    const control = shownLine?.control;
    endPreview();
    if (control) {
      control.focus({preventScroll:true});
      reveal(control);
    }
  };

  return {
    update, endPreview, showReviewLine, setReviewRunning,
    preview: () => shownLine?{prefixPly:shownLine.prefixPly,label:shownLine.label,moves:shownLine.line.moves.slice(0, step)}:null,
  };
}

export function mountVariantReview(section, {onBusy, onMove, onPreview, onLayout, load = LOAD_ANALYZER, loadReview = LOAD_REVIEW} = {}) {
  const find = id => section.querySelector('#variant-review-' + id);
  const start = find('start'), cancel = find('cancel'), content = find('content'), progress = find('progress');
  const state = find('status'), grade = find('grade'), title = find('move-title'), text = find('text');
  const alternative = find('alternative'), response = find('response');
  let game, key, selected = 0, job, analyzer, status = '', completed = 0, entries = new Map();

  function render() {
    section.hidden = !game?.moves.length;
    if (section.hidden) return;
    const entry = entries.get(selected);
    const total = game.moves.length;
    start.hidden = !!job;
    start.textContent = completed ? '다시 분석' : '분석 시작';
    cancel.hidden = !job;
    content.hidden = !status && completed === 0;
    state.textContent = status;
    progress.hidden = !job;
    progress.max = total;
    progress.value = completed;
    grade.hidden = !entry;
    title.hidden = !entry;
    grade.dataset.grade = entry?.grade || 'unavailable';
    grade.textContent = entry ? variantReviewGrade(entry.grade)[1] : '';
    title.textContent = entry?.title || '';
    text.textContent = entry?.text || (selected ? '이 수의 판정은 아직 없습니다.' : '기보에서 수를 선택하면 판정을 볼 수 있습니다.');
    alternative.hidden = !entry?.alternative?.length;
    response.hidden = !entry?.response?.length;
    onLayout?.();
  }

  function finish(message) {
    const hadJob = !!job;
    const focused = cancel === document.activeElement;
    job?.abort();
    job = null;
    analyzer?.dispose();
    analyzer = null;
    status = message;
    if (hadJob) onBusy?.(false);
    render();
    if (focused && game?.moves.length) start.focus({preventScroll:true});
  }

  function update(record, ply = 0) {
    const next = record ? recordKey(record) : null;
    if (next !== key) {
      game = record;
      key = next;
      completed = 0;
      entries.clear();
      finish('');
    }
    if (selected === ply) return;
    selected = ply;
    render();
  }

  start.onclick = async () => {
    if (!game?.moves.length || job) return;
    const current = game, controller = new AbortController(), total = current.moves.length;
    const active = () => job === controller && !controller.signal.aborted;
    job = controller;
    completed = 0;
    entries.clear();
    status = `분석 준비 중 · 0 / ${total}수`;
    onBusy?.(true);
    onMove?.();
    render();
    cancel.focus({preventScroll:true});
    try {
      const makeReview = await loadReview();
      if (!active()) return;
      const engine = await load();
      if (!active()) {
        engine.dispose();
        return;
      }
      analyzer = engine;
      const report = await makeReview(current,{
        analyzer,signal:controller.signal,
        onMove(entry, index) {
          if (!active()) return;
          entries.set(entry.ply, entry);
          completed = index + 1;
          status = `분석 중 · ${completed} / ${total}수`;
          onMove?.(entry);
          render();
        },
      });
      if (!active()) return;
      for (const entry of report) if (!entries.has(entry.ply)) {
        entries.set(entry.ply, entry);
        onMove?.(entry);
      }
      completed = entries.size;
      finish(`분석 완료 · ${completed} / ${total}수`);
    } catch (error) {
      if (active()) finish(error?.message || '전체 대국을 분석하지 못했습니다.');
    }
  };
  cancel.onclick = () => {
    finish(`분석 중단 · ${completed} / ${game.moves.length}수`);
  };
  alternative.onclick = () => onPreview?.({moves:entries.get(selected)?.alternative,prefixPly:selected-1,label:'대안 수순',control:alternative});
  response.onclick = () => onPreview?.({moves:entries.get(selected)?.response,prefixPly:selected,label:'상대 응수',control:response});

  return {update, entry:ply=>entries.get(ply)};
}
