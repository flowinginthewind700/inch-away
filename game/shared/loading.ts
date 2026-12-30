type LoadingState = 'loading' | 'ready' | 'error';

export interface LoadingProgress {
  set(label: string, percent: number, detail?: string): void;
  nextFrame(label?: string, percent?: number, detail?: string): Promise<void>;
  complete(label?: string): void;
  fail(error: unknown, message?: string): void;
}

function nextPaint() {
  if (document.visibilityState === 'hidden') {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

function createLoadingProgress(): LoadingProgress {
  const root = document.querySelector<HTMLElement>('#loading');
  const stage = root?.querySelector<HTMLElement>('#loading-stage') ?? null;
  const progress = root?.querySelector<HTMLElement>('#loading-progress') ?? null;
  const fill = root?.querySelector<HTMLElement>('#loading-bar') ?? null;
  const detail = root?.querySelector<HTMLElement>('#loading-detail') ?? null;
  const percent = root?.querySelector<HTMLElement>('#loading-percent') ?? null;
  const hint = root?.querySelector<HTMLElement>('#loading-hint') ?? null;
  let state: LoadingState = 'loading';
  let current = 0;
  let slowTimer: ReturnType<typeof setTimeout> | undefined;

  if (root && stage && detail && hint) {
    slowTimer = setTimeout(() => {
      if (state !== 'loading') return;
      hint.hidden = false;
    }, 8000);
  }

  function paint(label: string, value: number, copy?: string) {
    current = Math.max(current, Math.min(100, Math.max(0, Math.round(value))));
    if (!root) return;

    if (!stage || !progress || !fill || !detail || !percent) {
      root.textContent = `${label} · ${current}%`;
      return;
    }

    stage.textContent = label;
    detail.textContent = copy ?? '';
    percent.textContent = `${current}%`;
    fill.style.transform = `scaleX(${current / 100})`;
    progress.setAttribute('aria-valuenow', String(current));
    progress.setAttribute('aria-valuetext', `${current}%`);
  }

  return {
    set(label, value, copy) {
      if (state !== 'loading') return;
      paint(label, value, copy);
    },
    async nextFrame(label, value, copy) {
      if (state === 'loading' && label !== undefined && value !== undefined) {
        paint(label, value, copy);
      }
      await nextPaint();
    },
    complete(label = '准备就绪') {
      if (state !== 'loading') return;
      paint(label, 100, '第一帧已经绘制');
      state = 'ready';
      if (slowTimer !== undefined) clearTimeout(slowTimer);
      if (!root) return;
      root.dataset.state = 'ready';
      root.setAttribute('aria-busy', 'false');
      root.classList.add('is-ready');
      setTimeout(() => {
        if (root.isConnected) root.remove();
      }, 360);
    },
    fail(error, message = '请使用支持 WebGL 2 的浏览器') {
      if (state !== 'loading') return;
      state = 'error';
      if (slowTimer !== undefined) clearTimeout(slowTimer);
      if (root) {
        root.dataset.state = 'error';
        root.setAttribute('aria-busy', 'false');
        root.classList.add('is-error');
      }
      if (stage && detail && percent && progress) {
        stage.textContent = '载入失败';
        stage.setAttribute('aria-live', 'assertive');
        detail.textContent = message;
        percent.textContent = '';
        progress.setAttribute('aria-valuetext', `载入失败，${message}`);
        if (hint) hint.hidden = true;
      } else if (root) {
        root.textContent = `载入失败，${message}`;
      }
      console.error(error);
    },
  };
}

let shared: LoadingProgress | undefined;

export function loadingProgress() {
  return (shared ??= createLoadingProgress());
}
