
// ╔══════════════════════════════════════════════════════════╗
// ║ ── VERSION ──  (grep: APP_VERSION for build increment)   ║
// ╚══════════════════════════════════════════════════════════╝
const APP_VERSION = '0.1.29';

// ╔══════════════════════════════════════════════════════════╗
// ║ ── SETTINGS ──                                           ║
// ╚══════════════════════════════════════════════════════════╝
// ╔══════════════════════════════════════════════════════════╗
// ║                   CONFIGURABLE DEFAULTS                  ║
// ╚══════════════════════════════════════════════════════════╝
// Всё движение из точки A в точку B занимает 3 секунды.
const STAGE_MOTION_TOTAL_SECONDS = 3;
// Первые 0.7 секунды — мягкий разгон, последние 0.7 секунды — мягкая остановка.
const STAGE_MOTION_EDGE_SECONDS = 0.7;
// За разгон проходим первые 15% пути, за остановку — последние 15% пути.
const STAGE_MOTION_EDGE_PATH_PERCENT = 15;
// Значит, на ровное движение посередине остаётся 1.6 секунды и 70% пути:
// 3 - 0.7 - 0.7 = 1.6 секунды; 100% - 15% - 15% = 70% пути.
// Allowed mobile/tablet font sizes, in percent, presented by the settings slider.
const MOBILE_FONT_SCALE_STEPS = [100, 110, 120, 130, 140, 150];
// Initial mobile/tablet font scale, in percent; desktop typography is unaffected.
const DEFAULT_MOBILE_FONT_SCALE = 100;
// Время одного полного плавного моргания: загорелось и погасло.
const VALIDATION_PULSE_SECONDS = 2;
// Сколько раз повторить полное моргание.
const VALIDATION_PULSE_REPETITIONS = 3;

const DEFAULT_STAGE_MOTION = Object.freeze({
  totalSeconds: STAGE_MOTION_TOTAL_SECONDS,
  edgeSeconds: STAGE_MOTION_EDGE_SECONDS,
  edgePathPercent: STAGE_MOTION_EDGE_PATH_PERCENT,
});

// Строит плавное движение по трём понятным настройкам выше. Если разработчик
// случайно задаст невозможные значения, используется безопасный вариант по умолчанию.
export function createStageMotion(config = DEFAULT_STAGE_MOTION, distanceInStages = 1, sampleCount = 121) {
  const requested = {
    totalSeconds: Number(config.totalSeconds),
    edgeSeconds: Number(config.edgeSeconds),
    edgePathPercent: Number(config.edgePathPercent),
  };
  const basicValuesAreValid = Number.isFinite(requested.totalSeconds)
    && Number.isFinite(requested.edgeSeconds)
    && Number.isFinite(requested.edgePathPercent)
    && requested.totalSeconds >= 1
    && requested.edgeSeconds >= 0.2
    // Оставляем середине не меньше 0.5 секунды, чтобы она не мелькала рывком.
    && requested.totalSeconds - (2 * requested.edgeSeconds) >= 0.5
    && requested.edgePathPercent > 0
    && requested.edgePathPercent < 50;
  const requestedEdgeTime = requested.edgeSeconds / requested.totalSeconds;
  const requestedEdgePath = requested.edgePathPercent / 100;
  const requestedCruiseSpeed = (1 - (2 * requestedEdgePath)) / (1 - (2 * requestedEdgeTime));
  // Не принимаем сочетание, при котором рассчитанная кривая могла бы пойти назад.
  const valid = basicValuesAreValid
    && requestedEdgeTime * requestedCruiseSpeed <= 3 * requestedEdgePath;
  const settings = valid ? requested : DEFAULT_STAGE_MOTION;
  const safeDistance = Number.isFinite(Number(distanceInStages)) && Number(distanceInStages) > 0
    ? Number(distanceInStages)
    : 1;
  const edgeTime = settings.edgeSeconds / settings.totalSeconds;
  // Сначала переводим 15% одной карточки в долю всего дальнего перехода.
  const requestedEdgePathForDistance = (settings.edgePathPercent / 100) / safeDistance;
  // 15% — ориентир комфортного старта, а не жёсткая контрольная точка.
  // При дальнем переходе этого пути иногда мало для плавного разгона.
  // Тогда проходим чуть больше, чтобы скорость не менялась рывком.
  const minimumSmoothEdgePath = (0.4 * edgeTime) / (1 - (1.2 * edgeTime));
  const comfortableSmoothEdgePath = minimumSmoothEdgePath * 1.25;
  const edgePath = requestedEdgePathForDistance >= minimumSmoothEdgePath
    ? requestedEdgePathForDistance
    : comfortableSmoothEdgePath;
  const cruiseSpeed = (1 - (2 * edgePath)) / (1 - (2 * edgeTime));
  // Начинаем с нулевой скорости, затем набираем её без скачка. К концу разгона
  // скорость и ускорение уже точно совпадают со средней частью движения.
  const edgeEndSlope = cruiseSpeed * edgeTime;
  // Эта кривая соединяется с серединой с той же скоростью и тем же ускорением.
  // Поэтому на границе 0.7 секунды нет резкого «переключения передачи».
  const edgeA = (10 * edgePath) - (4 * edgeEndSlope);
  const edgeB = (-15 * edgePath) + (7 * edgeEndSlope);
  const edgeC = (6 * edgePath) - (3 * edgeEndSlope);

  const progressAt = (timeFraction) => {
    const time = Math.min(1, Math.max(0, timeFraction));
    if (time <= edgeTime) {
      const u = time / edgeTime;
      return (edgeA * u ** 3) + (edgeB * u ** 4) + (edgeC * u ** 5);
    }
    if (time >= 1 - edgeTime) return 1 - progressAt(1 - time);
    return edgePath + cruiseSpeed * (time - edgeTime);
  };

  const times = new Set([0, edgeTime, 1 - edgeTime, 1]);
  const samples = Math.max(21, Math.min(121, Math.round(sampleCount)));
  for (let index = 0; index < samples; index += 1) times.add(index / (samples - 1));
  const stops = [...times]
    .sort((a, b) => a - b)
    // В linear() путь — обычное число 0..1, а процентом записывается только время.
    .map((time) => `${progressAt(time).toFixed(5)} ${(time * 100).toFixed(3)}%`);

  return {
    ...settings,
    distanceInStages: safeDistance,
    effectiveEdgePath: edgePath,
    progressAt,
    easing: `linear(${stops.join(', ')})`,
    // Безопасная анимация для старых браузеров без поддержки CSS linear().
    fallbackEasing: 'cubic-bezier(0.42, 0, 0.58, 1)',
  };
}

export function supportsLinearTimingFunction(cssApi = globalThis.CSS) {
  return typeof cssApi?.supports !== 'function'
    || cssApi.supports('transition-timing-function', 'linear(0, 1)');
}

export const STAGE_MOTION = createStageMotion();

import React, { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { APP_ICONS, getSectionIcon } from './icons';
import EmojiIcon from './components/EmojiIcon';
import RequirementAnalyzer from './components/RequirementAnalyzer';
import LLMLimits from './components/LLMLimits';
import Navigation from './components/Navigation';
import PlatformWorkspace from './components/PlatformWorkspace';

export const FOLD_LAYOUT_QUERY = '(max-width: 920px), (min-width: 921px) and (max-width: 1180px) and (hover: none) and (pointer: coarse)';

const translations = {
  en: {
    apiConnected: 'API online',
    apiError: 'API error',
    checking: 'Checking',
    menu: 'Menu',
    close: 'Close',
    navigation: 'Navigation',
    settings: 'Settings',
    theme: 'Theme',
    mobileFontSize: 'Phone and tablet font size',
    transitionFast: 'Fast',
    transitionNormal: 'Normal',
    transitionSlow: 'Slow',
    light: 'Light',
    dark: 'Dark',
    language: 'Language',
    english: 'en',
    russian: 'ru',
    lightIcon: '☼',
    darkIcon: '☾',
    tabs: {
      businessIdea: 'Business idea',
      requirements: 'Requirements',
      architecture: 'Architecture',
      development: 'Development',
      codeReview: 'Code review',
      testing: 'Testing',
      release: 'Release',
      metrics: 'Metrics',
    },
    placeholders: {
      qa: 'QA Agent is planned for the next module.',
      review: 'Code Review Agent is planned for the next module.',
      metrics: 'Metrics Dashboard is planned for the next module.',
    },
    workflow: {
      captions: {
        businessIdea: 'Describe in plain words',
        requirements: 'Analyze into requirements',
        architecture: 'Architecture and specification',
        development: 'Implementation work',
        codeReview: 'Code quality gate',
        testing: 'QA validation',
        release: 'Deploy safely',
      },
      status: {
        needsInput: 'Needs input',
        awaitingAnalysis: 'Awaiting analysis',
        analyzing: 'Analyzing',
        ready: 'Ready',
        confirmed: 'Confirmed',
        waiting: 'Waiting',
        inProgress: 'In progress',
      },
      panels: {
        ideaTitle: 'Business Idea Intake Agent',
        ideaEyebrow: 'Business idea',
        ideaText: 'Describe the idea in plain language: what should change, for whom, and what constraints matter.',
        requirementsTitle: 'Requirement Analyst Agent',
        requirementsEyebrow: 'Requirements gate',
        requirementsText: 'Review or refine the generated problem statement, user story, acceptance criteria, risks, dependencies, and tasks.',
        requirementsInput: 'Requirement comments, priorities, or missing details',
        architectureTitle: 'Solution Architect Agent',
        architectureEyebrow: 'Architecture, specification',
        architectureText: 'Prepare architecture, technical specification, integration boundaries, data impact, security constraints, and tradeoffs.',
        architectureInput: 'Architecture notes, constraints, or target design',
        developmentTitle: 'Implementation Agent',
        developmentEyebrow: 'Development',
        buildText: 'Plan the implementation from the architecture artifact: APIs, components, data changes, task breakdown, code standards, and dependencies.',
        buildInput: 'Implementation notes, task plan, or code context',
        reviewTitle: 'Code Review Agent',
        reviewEyebrow: 'Code review',
        reviewText: 'Paste implementation notes or code diff. This step is highlighted until QA context or requirement output is available.',
        reviewInput: 'Code diff or implementation notes',
        testingTitle: 'QA / Test Agent',
        testingEyebrow: 'Testing',
        testingText: 'Generate and review functional, negative, edge-case, integration, and regression tests from the implementation artifact.',
        testingInput: 'Test notes, risks, or target coverage',
        releaseTitle: 'DevOps / Release Agent',
        releaseEyebrow: 'Release',
        releaseText: 'Check deployment readiness, rollback criteria, monitoring, operational risks, and Definition of Done before production rollout.',
        releaseInput: 'Release notes, deployment constraints, or rollback criteria',
        metricsTitle: 'Metrics',
        metricsEyebrow: 'Live metrics',
        metricsText: 'Track AI runs, acceptance rate, human review, risks, time savings, token usage, and provider limits as cross-cutting governance.',
        metricsInput: 'Management notes or metric focus',
      },
    },
    requirement: {
      eyebrow: 'Business Idea Intake Agent',
      title: 'Business idea',
      businessIdea: 'Business Idea *',
      productContext: 'Product Context',
      constraints: 'Constraints',
      businessPlaceholder: 'Add ability for users to dispute bonus charges',
      contextPlaceholder: 'B2C loyalty program with bonus point system',
      constraintsPlaceholder: 'Integrates with payment service, target release Q2',
      analyze: 'Analyze Requirement',
      analyzing: 'Analyzing...',
      clear: 'Clear',
      artifactEyebrow: 'PDLC artifact',
      artifact: 'Requirement artifact',
      review: 'Ready for review',
      awaitingIdea: 'Awaiting analysis',
      loading: 'Analyzing requirement with the configured LLM...',
      artifactReadyNote: 'Requirement artifact is ready. Review the sections before sending it to the next PDLC step.',
      emptyTitle: 'Ready for analysis',
      emptyText: 'Fill in the idea and run the analyst to generate problem statement, story, criteria, risks, and tasks.',
      noItems: 'No items returned.',
      noProblem: 'No problem statement returned.',
      noStory: 'No user story returned.',
      failed: 'Failed to analyze requirement',
      error: 'Error analyzing requirement',
      agentPipelineTitle: 'Agent workflow',
      agentDeveloper: 'Developer Agent',
      agentDeveloperHint: 'Creates a technical implementation plan from the requirement artifact.',
      agentConfirmRequirement: 'Confirm requirement',
      agentTester: 'Test Agent',
      agentTesterHint: 'Generates test cases after the implementation plan is confirmed.',
      agentConfirmDeveloper: 'Confirm implementation',
      agentAwaitingDeveloper: 'Waiting for developer plan...',
      sections: {
        problem: 'Problem statement',
        story: 'User story',
        criteria: 'Acceptance criteria',
        tasks: 'Development tasks',
        risks: 'Risks',
        dependencies: 'Dependencies',
        edgeCases: 'Edge cases',
      },
    },
    limits: {
      eyebrow: 'LLM Controls',
      title: 'Current provider limits',
      refresh: 'Refresh',
      refreshing: 'Refreshing...',
      loading: 'Loading current LLM limit data...',
      failed: 'Failed to load LLM limits',
      demoTitle: 'Demo data',
      demoMessage: 'Backend limits endpoint is not ready yet. Showing realistic provider limits for the demo.',
      connected: 'is connected',
      provider: 'Provider',
      model: 'Model',
      plan: 'Plan',
      freeTier: 'Free tier',
      paid: 'Paid / BYOK',
      updated: 'Updated',
      creditUsage: 'Credit usage',
      noHardLimit: 'No hard limit',
      used: 'used',
      spent: 'spent',
      notSet: 'Not set',
      now: 'Now',
      unknown: 'Unknown',
      default: 'Default',
      stats: {
        limit: 'Limit',
        remaining: 'Remaining',
        usage: 'Usage',
        usageToday: 'Usage today',
        usageWeek: 'Usage week',
        usageMonth: 'Usage month',
        byokUsage: 'BYOK usage',
        byokDaily: 'BYOK daily',
        byokWeek: 'BYOK week',
        byokMonth: 'BYOK month',
        limitReset: 'Limit reset',
        keyExpires: 'Key expires',
        rateLimit: 'Rate limit',
      },
    },
  },
  ru: {
    mobileFontSize: '\u0420\u0430\u0437\u043c\u0435\u0440 \u0448\u0440\u0438\u0444\u0442\u0430 \u043d\u0430 \u0442\u0435\u043b\u0435\u0444\u043e\u043d\u0435 \u0438 \u043f\u043b\u0430\u043d\u0448\u0435\u0442\u0435',
    apiConnected: 'API онлайн',
    apiError: 'Ошибка API',
    checking: 'Проверка',
    menu: 'Меню',
    close: 'Закрыть',
    navigation: 'Навигация',
    settings: 'Настройки',
    theme: 'Тема',
    light: 'Светлая',
    dark: 'Темная',
    language: 'Язык',
    english: 'en',
    russian: 'ru',
    lightIcon: '☼',
    darkIcon: '☾',
    tabs: {
      businessIdea: 'Бизнес идея',
      requirements: 'Требования',
      architecture: 'Архитектура',
      development: 'Разработка',
      codeReview: 'Code review',
      testing: 'Тестирование',
      release: 'Релиз',
      metrics: 'Метрики',
    },
    placeholders: {
      qa: 'QA Agent запланирован для следующего модуля.',
      review: 'Code Review Agent запланирован для следующего модуля.',
      metrics: 'Metrics Dashboard запланирован для следующего модуля.',
    },
    workflow: {
      captions: {
        businessIdea: 'Описать простыми словами',
        requirements: 'Разобрать в требования',
        architecture: 'Архитектура и спецификация',
        development: 'Работа реализации',
        codeReview: 'Проверка кода',
        testing: 'QA-проверка',
        release: 'Безопасный выпуск',
      },
      status: {
        needsInput: 'Нужно заполнить',
        awaitingAnalysis: 'Ожидает анализа',
        analyzing: 'Анализ',
        ready: 'Готово',
        confirmed: 'Подтверждено',
        waiting: 'Ожидает входа',
        inProgress: 'В работе',
      },
      panels: {
        ideaTitle: 'Business Idea Intake Agent',
        ideaEyebrow: 'Бизнес идея',
        ideaText: 'Опиши идею простыми словами: что нужно изменить, для кого это делается и какие ограничения важны.',
        requirementsTitle: 'Requirement Analyst Agent',
        requirementsEyebrow: 'Требования',
        requirementsText: 'Проверь или уточни problem statement, user story, acceptance criteria, риски, зависимости и задачи.',
        requirementsInput: 'Комментарии к требованиям, приоритеты или недостающие детали',
        architectureTitle: 'Solution Architect Agent',
        architectureEyebrow: 'Архитектура, спецификация',
        architectureText: 'Подготовь архитектуру, техническую спецификацию, границы интеграций, влияние на данные, security constraints и tradeoffs.',
        architectureInput: 'Архитектурные заметки, ограничения или целевой дизайн',
        developmentTitle: 'Implementation Agent',
        developmentEyebrow: 'Разработка',
        buildText: 'Планирует реализацию по архитектурному артефакту: API, компоненты, изменения данных, декомпозиция задач, стандарты кода и зависимости.',
        buildInput: 'Заметки реализации, task plan или code context',
        reviewTitle: 'Code Review Agent',
        reviewEyebrow: 'Code review',
        reviewText: 'Вставь заметки по реализации или code diff. Шаг подсвечивается, пока нет входного артефакта требований или QA-контекста.',
        reviewInput: 'Code diff или заметки реализации',
        testingTitle: 'QA / Test Agent',
        testingEyebrow: 'Тестирование',
        testingText: 'Сформируй и проверь функциональные, негативные, пограничные, интеграционные и регрессионные тесты по артефакту реализации.',
        testingInput: 'Тестовые заметки, риски или целевое покрытие',
        releaseTitle: 'DevOps / Release Agent',
        releaseEyebrow: 'Релиз',
        releaseText: 'Проверяет deployment readiness, rollback criteria, monitoring, operational risks и Definition of Done перед выпуском в production.',
        releaseInput: 'Release notes, ограничения деплоя или rollback criteria',
        metricsTitle: 'Метрики',
        metricsEyebrow: 'Live metrics',
        metricsText: 'Отслеживай AI runs, acceptance rate, human review, риски, экономию времени, расход токенов и лимиты провайдера как сквозной governance.',
        metricsInput: 'Управленческие заметки или фокус метрик',
      },
    },
    requirement: {
      eyebrow: 'Агент бизнес-идеи',
      title: 'Бизнес идея',
      businessIdea: 'Бизнес-идея *',
      productContext: 'Контекст продукта',
      constraints: 'Ограничения',
      businessPlaceholder: 'Добавить возможность оспаривать списания бонусов',
      contextPlaceholder: 'B2C loyalty program with bonus point system',
      constraintsPlaceholder: 'Интеграция с payment service, целевой релиз Q2',
      analyze: 'Проанализировать',
      analyzing: 'Анализ...',
      clear: 'Очистить',
      artifactEyebrow: 'Артефакт PDLC',
      artifact: 'Артефакт требований',
      review: 'Готово к проверке',
      awaitingIdea: 'Ожидает анализа',
      loading: 'Анализируем требование через настроенную LLM...',
      artifactReadyNote: 'Артефакт сформирован. Проверь секции перед передачей на следующий PDLC-этап.',
      emptyTitle: 'Готово к анализу',
      emptyText: 'Заполни идею и запусти аналитика, чтобы получить problem statement, user story, критерии, риски и задачи.',
      noItems: 'Пока нет данных.',
      noProblem: 'Будет заполнено после анализа.',
      noStory: 'Будет заполнено после анализа.',
      failed: 'Не удалось проанализировать требование',
      error: 'Ошибка анализа требования',
      agentPipelineTitle: 'Рабочий процесс агентов',
      agentDeveloper: 'Агент-разработчик',
      agentDeveloperHint: 'Генерирует технический план по требованию.',
      agentConfirmRequirement: 'Подтвердить требование',
      agentTester: 'Агент тестирования',
      agentTesterHint: 'Готовит тесты на основе плана реализации.',
      agentConfirmDeveloper: 'Подтвердить реализацию',
      agentAwaitingDeveloper: 'Ожидание плана разработчика...',
      sections: {
        problem: 'Описание проблемы',
        story: 'Пользовательская история',
        criteria: 'Критерии приемки',
        tasks: 'Задачи разработки',
        risks: 'Риски',
        dependencies: 'Зависимости',
        edgeCases: 'Пограничные сценарии',
      },
    },
    limits: {
      eyebrow: 'Контроль LLM',
      title: 'Актуальные лимиты провайдера',
      refresh: 'Обновить',
      refreshing: 'Обновление...',
      loading: 'Загружаем актуальные лимиты LLM...',
      failed: 'Не удалось загрузить лимиты LLM',
      connected: 'подключен',
      provider: 'Провайдер',
      model: 'Модель',
      plan: 'План',
      freeTier: 'Free tier',
      paid: 'Paid / BYOK',
      updated: 'Обновлено',
      creditUsage: 'Расход кредитов',
      noHardLimit: 'Без жесткого лимита',
      used: 'использовано',
      spent: 'потрачено',
      notSet: 'Не задано',
      now: 'Сейчас',
      unknown: 'Неизвестно',
      default: 'По умолчанию',
      stats: {
        limit: 'Лимит',
        remaining: 'Остаток',
        usage: 'Расход',
        usageToday: 'Расход сегодня',
        usageWeek: 'Расход за неделю',
        usageMonth: 'Расход за месяц',
        byokUsage: 'BYOK расход',
        byokDaily: 'BYOK сегодня',
        byokWeek: 'BYOK неделя',
        byokMonth: 'BYOK месяц',
        limitReset: 'Сброс лимита',
        keyExpires: 'Ключ истекает',
        rateLimit: 'Rate limit',
      },
    },
  },
};

function readStoredValue(key, fallback, allowed) {
  const value = window.localStorage.getItem(key);
  return allowed.includes(value) ? value : fallback;
}

function readStoredMobileFontScale() {
  const stored = Number(window.localStorage.getItem('ai-pdlc-mobile-font-scale'));
  return MOBILE_FONT_SCALE_STEPS.includes(stored) ? stored : DEFAULT_MOBILE_FONT_SCALE;
}

function SegmentedControl({ label, options, value, onChange }) {
  return (
    <div className="segmented-control" aria-label={label} style={{ '--segment-count': options.length }}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={value === option.value ? 'active' : ''}
          onClick={() => onChange(option.value)}
          title={option.title || option.label}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function StepSlider({ id, label, value, onChange, steps, formatValue, ariaValueText }) {
  const currentIndex = Math.max(0, steps.findIndex((step) => step === value));
  const displayValue = formatValue(value);

  return (
    <div
      className="step-slider"
      aria-label={label}
      style={{ '--slider-position': currentIndex / (steps.length - 1) }}
    >
      <output className="step-slider-value" htmlFor={id}>
        {displayValue}
      </output>
      <input
        id={id}
        type="range"
        min="0"
        max={steps.length - 1}
        step="1"
        value={currentIndex}
        onChange={(event) => onChange(steps[Number(event.target.value)])}
        aria-label={label}
        aria-valuetext={ariaValueText(value)}
      />
      <div className="step-slider-ticks" aria-hidden="true">
        {steps.map((step) => (
          <span key={step} />
        ))}
      </div>
    </div>
  );
}

function WorkflowStagePanel({
  title,
  description,
  inputLabel,
  value,
  onChange,
  statusText,
  needsAttention,
  upstreamSummary,
}) {
  return (
    <section className={`workspace workflow-stage-panel ${needsAttention ? 'needs-attention' : ''}`}>
      <div className="stage-card">
        <div className="stage-agent-strip">
          <div className="stage-agent-copy">
            <strong>{title}</strong>
            <span>{description}</span>
          </div>
        </div>

        <div className="stage-body">
          {upstreamSummary && (
            <div className="stage-upstream">
              <h3>Input artifact</h3>
              <p>{upstreamSummary}</p>
            </div>
          )}
          <div className="form-group stage-input">
            <label htmlFor={`${title}-input`}>{inputLabel}</label>
            <textarea
              id={`${title}-input`}
              value={value}
              onChange={(event) => onChange(event.target.value)}
              rows={7}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function MetricsDemoPanel({ locale }) {
  const ru = locale === 'ru';
  const copy = ru
    ? {
        title: 'Метрики PDLC',
        subtitle: 'Демо-срез для steering committee: скорость, качество, gates и участие человека.',
        period: 'Спринт 14 · 17 июня',
        funnel: 'Воронка артефактов',
        gates: 'Approval gates',
        savings: 'Эффект автоматизации',
        risks: 'Риски релиза',
        kpis: [
          { label: 'Готовность релиза', value: '86%', delta: '+12 п.п.', tone: 'good' },
          { label: 'AI acceptance rate', value: '74%', delta: '31 из 42', tone: 'good' },
          { label: 'Средний gate cycle', value: '18 мин', delta: '-42%', tone: 'good' },
          { label: 'Открытые риски', value: '3', delta: '1 high', tone: 'warn' },
        ],
        flow: [
          { label: 'Идеи', value: 18, width: 100 },
          { label: 'Требования', value: 14, width: 78 },
          { label: 'Архитектура', value: 11, width: 61 },
          { label: 'QA ready', value: 9, width: 50 },
          { label: 'Release ready', value: 7, width: 39 },
        ],
        gateRows: [
          { name: 'Requirements', status: 'Approved', owner: 'PO', tone: 'good' },
          { name: 'Architecture', status: 'Approved with notes', owner: 'Architect', tone: 'good' },
          { name: 'Testing', status: 'Review today', owner: 'QA Lead', tone: 'warn' },
          { name: 'Release', status: 'Blocked by risk', owner: 'DevOps', tone: 'bad' },
        ],
        impact: [
          { label: 'Сэкономлено времени', value: '34 ч' },
          { label: 'Ручных правок', value: '19%' },
          { label: 'Повторных прогонов', value: '6' },
        ],
      }
    : {
        title: 'PDLC Metrics',
        subtitle: 'Demo snapshot for steering review: speed, quality, gates, and human oversight.',
        period: 'Sprint 14 · Jun 17',
        funnel: 'Artifact funnel',
        gates: 'Approval gates',
        savings: 'Automation impact',
        risks: 'Release risks',
        kpis: [
          { label: 'Release readiness', value: '86%', delta: '+12 pts', tone: 'good' },
          { label: 'AI acceptance rate', value: '74%', delta: '31 of 42', tone: 'good' },
          { label: 'Avg gate cycle', value: '18 min', delta: '-42%', tone: 'good' },
          { label: 'Open risks', value: '3', delta: '1 high', tone: 'warn' },
        ],
        flow: [
          { label: 'Ideas', value: 18, width: 100 },
          { label: 'Requirements', value: 14, width: 78 },
          { label: 'Architecture', value: 11, width: 61 },
          { label: 'QA ready', value: 9, width: 50 },
          { label: 'Release ready', value: 7, width: 39 },
        ],
        gateRows: [
          { name: 'Requirements', status: 'Approved', owner: 'PO', tone: 'good' },
          { name: 'Architecture', status: 'Approved with notes', owner: 'Architect', tone: 'good' },
          { name: 'Testing', status: 'Review today', owner: 'QA Lead', tone: 'warn' },
          { name: 'Release', status: 'Blocked by risk', owner: 'DevOps', tone: 'bad' },
        ],
        impact: [
          { label: 'Time saved', value: '34 h' },
          { label: 'Manual edits', value: '19%' },
          { label: 'Re-runs', value: '6' },
        ],
      };

  return (
    <section className="workspace metrics-demo-panel">
      <div className="stage-card">
        <div className="metrics-demo-header">
          <div>
            <p className="eyebrow">{copy.period}</p>
            <h2 className="icon-label"><EmojiIcon icon={APP_ICONS.metricsDashboard} />{copy.title}</h2>
            <p>{copy.subtitle}</p>
          </div>
          <span className="metrics-demo-badge">DEMO</span>
        </div>

        <div className="metrics-kpi-grid">
          {copy.kpis.map((item) => (
            <div className={`metrics-kpi-card ${item.tone}`} key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <small>{item.delta}</small>
            </div>
          ))}
        </div>

        <div className="metrics-section">
          <h3>{copy.funnel}</h3>
          <div className="metrics-funnel">
            {copy.flow.map((item) => (
              <div className="metrics-funnel-row" key={item.label}>
                <span>{item.label}</span>
                <div className="metrics-funnel-track">
                  <i style={{ width: `${item.width}%` }} />
                </div>
                <strong>{item.value}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="metrics-section">
          <h3>{copy.gates}</h3>
          <div className="metrics-gate-list">
            {copy.gateRows.map((gate) => (
              <div className={`metrics-gate-row ${gate.tone}`} key={gate.name}>
                <span>{gate.name}</span>
                <strong>{gate.status}</strong>
                <small>{gate.owner}</small>
              </div>
            ))}
          </div>
        </div>

        <div className="metrics-impact-row" aria-label={copy.savings}>
          {copy.impact.map((item) => (
            <div key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function formatStepText(step, locale) {
  if (!step) {
    return '';
  }
  return locale === 'ru' ? step.label : step.label.toLowerCase();
}

function getArtifactTitle(step, locale) {
  if (!step) {
    return locale === 'ru' ? 'Финальный артефакт' : 'Final artifact';
  }
  const ruTitles = {
    requirements: 'Артефакт требований',
    architecture: 'Архитектурная спецификация',
    development: 'План разработки',
    'code-review': 'Артефакт code review',
    testing: 'План тестирования',
    release: 'Релизный пакет',
  };
  const enTitles = {
    requirements: 'Requirement artifact',
    architecture: 'Architecture specification',
    development: 'Development plan',
    'code-review': 'Code review artifact',
    testing: 'Test plan',
    release: 'Release package',
  };
  return (locale === 'ru' ? ruTitles : enTitles)[step.id] || step.label;
}

function createArtifact(step, source, locale) {
  const sourceText = source?.trim() || (locale === 'ru' ? 'Входной артефакт предыдущего этапа.' : 'Previous stage input artifact.');
  const ru = {
    requirements: [
      { title: 'Описание проблемы', body: `Сформировать решение для: ${sourceText}` },
      { title: 'Пользовательская история', body: `Как пользователь, я хочу получить изменение "${sourceText}", чтобы улучшить продуктовый опыт и снизить операционные ошибки.` },
      { title: 'Критерии приемки', items: ['Пользователь видит понятный сценарий работы.', 'Система сохраняет статус обработки.', 'Ошибки и спорные состояния логируются.'] },
      { title: 'Риски', items: ['Недостаточно бизнес-контекста.', 'Не подтверждены ограничения интеграций.', 'Нужна проверка юридических требований.'] },
    ],
    architecture: [
      { title: 'Целевая схема', body: 'Определить сервисы, API-контракты, модели данных и границы ответственности компонентов.' },
      { title: 'Интеграции', items: ['Проверить платежный контур.', 'Согласовать события уведомлений.', 'Зафиксировать требования к аудиту.'] },
      { title: 'Нефункциональные требования', items: ['SLA на обработку операций.', 'Трассировка запросов.', 'Контроль доступа и защита данных.'] },
    ],
    development: [
      { title: 'План реализации', items: ['Подготовить модели данных и миграции.', 'Реализовать API и бизнес-логику.', 'Добавить обработку ошибок и мониторинг.'] },
      { title: 'Definition of Done', items: ['Код покрыт тестами.', 'Контракты согласованы.', 'Фича готова к ревью.'] },
    ],
    'code-review': [
      { title: 'Фокус ревью', items: ['Корректность бизнес-логики.', 'Безопасность и обработка ошибок.', 'Поддерживаемость кода и границы модулей.'] },
      { title: 'Открытые вопросы', body: 'Проверить спорные решения до передачи в тестирование.' },
    ],
    testing: [
      { title: 'Тестовые сценарии', items: ['Happy path.', 'Ошибки интеграций.', 'Повторная отправка операции.', 'Права доступа и аудит.'] },
      { title: 'Регрессия', body: 'Проверить смежные сценарии, которые используют тот же платежный и уведомительный контур.' },
    ],
    release: [
      { title: 'План релиза', items: ['Фича-флаг включен.', 'Мониторинг настроен.', 'Rollback-критерии согласованы.'] },
      { title: 'Операционная готовность', body: 'Поддержка понимает сценарий, алерты и коммуникации с пользователями.' },
    ],
  };
  const en = {
    requirements: [
      { title: 'Problem statement', body: `Create a solution for: ${sourceText}` },
      { title: 'User story', body: `As a user, I want "${sourceText}" so the product experience improves and operational errors go down.` },
      { title: 'Acceptance criteria', items: ['The user has a clear workflow.', 'The system stores processing status.', 'Errors and disputed states are logged.'] },
      { title: 'Risks', items: ['Business context may be incomplete.', 'Integration constraints are not confirmed.', 'Legal requirements need review.'] },
    ],
    architecture: [
      { title: 'Target design', body: 'Define services, API contracts, data models, and component ownership boundaries.' },
      { title: 'Integrations', items: ['Validate payment flow.', 'Align notification events.', 'Document audit requirements.'] },
      { title: 'Non-functional requirements', items: ['Processing SLA.', 'Request tracing.', 'Access control and data protection.'] },
    ],
    development: [
      { title: 'Implementation plan', items: ['Prepare data models and migrations.', 'Build APIs and business logic.', 'Add error handling and monitoring.'] },
      { title: 'Definition of Done', items: ['Code is covered by tests.', 'Contracts are aligned.', 'Feature is ready for review.'] },
    ],
    'code-review': [
      { title: 'Review focus', items: ['Business logic correctness.', 'Security and error handling.', 'Code maintainability and module boundaries.'] },
      { title: 'Open questions', body: 'Resolve disputed implementation decisions before testing.' },
    ],
    testing: [
      { title: 'Test scenarios', items: ['Happy path.', 'Integration failures.', 'Repeated operation submission.', 'Access rights and audit.'] },
      { title: 'Regression', body: 'Check adjacent workflows that use the same payment and notification paths.' },
    ],
    release: [
      { title: 'Release plan', items: ['Feature flag is ready.', 'Monitoring is configured.', 'Rollback criteria are agreed.'] },
      { title: 'Operational readiness', body: 'Support understands the workflow, alerts, and user communication path.' },
    ],
  };
  return {
    title: getArtifactTitle(step, locale),
    generatedAt: new Date().toISOString(),
    sections: ((locale === 'ru' ? ru : en)[step.id] || [{ title: step.label, body: sourceText }]),
  };
}

function artifactToText(artifact) {
  if (!artifact) {
    return '';
  }
  return artifact.sections
    .map((section) => {
      const content = section.body || section.items?.join('\n') || '';
      return `${section.title}\n${content}`;
    })
    .join('\n\n');
}

function artifactHasContent(artifact) {
  return Boolean(artifact?.sections?.some((section) => {
    if (typeof section?.body === 'string' && section.body.trim()) return true;
    return section?.items?.some((item) => typeof item === 'string' && item.trim());
  }));
}

function getStageSource(input, artifact) {
  if (typeof input === 'string' && input.trim()) return input.trim();
  return artifactHasContent(artifact) ? artifactToText(artifact).trim() : '';
}

function createManualArtifact(step, text, locale) {
  return {
    title: getArtifactTitle(step, locale),
    generatedAt: new Date().toISOString(),
    sections: [
      {
        title: locale === 'ru' ? 'Ручной ввод' : 'Manual input',
        body: text,
      },
    ],
  };
}

function clampArtifactField(text) {
  if (!text || text.length <= 160) {
    return text;
  }
  return `${text.slice(0, 157)}...`;
}

function createStageArtifact(step, source, locale, filled = true) {
  const sourceText = source?.trim() || (locale === 'ru' ? 'Контекст предыдущего этапа пока не заполнен.' : 'Previous stage context is not filled yet.');
  const blank = '';
  const value = (text) => (filled ? clampArtifactField(text) : blank);
  const list = (...items) => (filled ? items : ['']);
  const ru = {
    'business-idea': [
      { title: 'Бизнес-идея', body: value(sourceText) },
      { title: 'Контекст продукта', body: value('B2C loyalty platform: пользователи видят бонусы, транзакции и обращения в мобильном приложении.') },
      { title: 'Ограничения', body: value('Интеграция с платежным провайдером, аудит спорных операций, релиз без влияния на текущие начисления.') },
    ],
    requirements: [
      { title: 'Описание проблемы', body: value(`Нужно снизить ручную обработку и ошибки в процессе: ${sourceText}`) },
      { title: 'Пользовательская история', body: value(`Как клиент программы лояльности, я хочу подать и отслеживать спор по бонусной операции, чтобы быстро исправить ошибочное списание.`) },
      { title: 'Критерии приемки', items: list('Пользователь создает спор из истории операций.', 'Система показывает статус рассмотрения.', 'Все решения и ошибки логируются для аудита.') },
      { title: 'Риски', items: list('Недостаточный контекст платежной операции.', 'Несогласованные юридические сроки рассмотрения.', 'Ошибочная повторная обработка одного спора.') },
      { title: 'Зависимости', items: list('Платежный провайдер.', 'Сервис уведомлений.', 'Компонент истории бонусных операций.') },
      { title: 'Пограничные сценарии', items: list('Повторная отправка одного спора.', 'Недоступен платежный провайдер.', 'Операция уже была компенсирована вручную.') },
      { title: 'Задачи разработки', items: list('Спроектировать модель спора.', 'Добавить API создания и просмотра споров.', 'Добавить статусы, аудит и уведомления.') },
    ],
    architecture: [
      { title: 'Входной артефакт требований', body: value(sourceText) },
      { title: 'Целевая архитектура', body: value('Добавить dispute-service между UI, bonus-ledger и payment-adapter. Хранить состояние спора отдельно от транзакции.') },
      { title: 'API и контракты', items: list('POST /bonus-disputes', 'GET /bonus-disputes/{id}', 'GET /transactions/{id}/dispute-status') },
      { title: 'Данные', items: list('dispute_id, transaction_id, reason, status, audit_events.', 'Индексы по user_id и transaction_id.', 'Срок хранения аудита не меньше 24 месяцев.') },
      { title: 'Интеграции', items: list('payment-adapter для проверки операции.', 'notification-service для смены статуса.', 'admin console для ручного решения.') },
      { title: 'НФТ и безопасность', items: list('P95 ответа API до 400 мс.', 'PII маскируется в логах.', 'Все смены статуса трассируются.') },
    ],
    development: [
      { title: 'Входная спецификация', body: value(sourceText) },
      { title: 'План реализации', items: list('Создать миграции и модель dispute.', 'Реализовать REST API и проверки идемпотентности.', 'Добавить UI-состояния создания и просмотра спора.') },
      { title: 'Компоненты кода', items: list('dispute-service', 'mobile loyalty UI', 'admin console', 'payment-adapter client') },
      { title: 'Наблюдаемость', items: list('Метрики создания, решения и ошибок.', 'Correlation ID на весь workflow.', 'Алерт на рост отказов провайдера.') },
      { title: 'Definition of Done', items: list('Контракты покрыты тестами.', 'Feature flag настроен.', 'Документация API обновлена.') },
    ],
    'code-review': [
      { title: 'Входной артефакт разработки', body: value(sourceText) },
      { title: 'Фокус ревью', items: list('Корректность переходов статусов.', 'Идемпотентность создания спора.', 'Отсутствие PII в логах.') },
      { title: 'Критичные проверки', items: list('Нет возможности открыть два активных спора на одну операцию.', 'Ошибки провайдера не теряют пользовательский запрос.', 'Права доступа проверяются на каждом API.') },
      { title: 'Запросы на исправление', items: list('Добавить тест на повторный submit.', 'Уточнить обработку timeout payment-adapter.', 'Проверить миграцию индексов на больших таблицах.') },
    ],
    testing: [
      { title: 'Входной артефакт ревью', body: value(sourceText) },
      { title: 'Функциональные тесты', items: list('Создание спора по валидной операции.', 'Просмотр статуса спора.', 'Получение уведомления при смене статуса.') },
      { title: 'Негативные сценарии', items: list('Повторный спор по той же операции.', 'Недоступен платежный провайдер.', 'Операция принадлежит другому пользователю.') },
      { title: 'Регрессия', items: list('История операций.', 'Начисление и списание бонусов.', 'Уведомления личного кабинета.') },
      { title: 'Тестовые данные', body: value('Набор операций: успешная покупка, возврат, ручная корректировка, операция без бонусов.') },
    ],
    release: [
      { title: 'Входной тестовый артефакт', body: value(sourceText) },
      { title: 'План релиза', items: list('Включить feature flag для 5% пользователей.', 'Проверить метрики ошибок и SLA.', 'Расширить rollout после 24 часов стабильности.') },
      { title: 'Rollback', items: list('Отключить feature flag.', 'Оставить API read-only для существующих споров.', 'Сохранить аудит созданных обращений.') },
      { title: 'Мониторинг', items: list('dispute_create_error_rate', 'payment_adapter_timeout_rate', 'median_resolution_time') },
      { title: 'Коммуникации', body: value('Поддержка получает шаблоны ответов и инструкцию по ручной эскалации спорных операций.') },
    ],
  };
  const en = {
    'business-idea': [
      { title: 'Business idea', body: value(sourceText) },
      { title: 'Product context', body: value('B2C loyalty platform where customers view bonus balance, transactions, and support requests in a mobile app.') },
      { title: 'Constraints', body: value('Payment provider integration, disputed-operation audit trail, release without affecting current accruals.') },
    ],
    requirements: [
      { title: 'Problem statement', body: value(`Reduce manual handling and operational errors in: ${sourceText}`) },
      { title: 'User story', body: value('As a loyalty customer, I want to submit and track a bonus-operation dispute so an incorrect charge can be resolved quickly.') },
      { title: 'Acceptance criteria', items: list('The user creates a dispute from transaction history.', 'The system shows processing status.', 'All decisions and errors are logged for audit.') },
      { title: 'Risks', items: list('Payment-operation context is incomplete.', 'Legal response windows are not aligned.', 'The same dispute can be processed twice.') },
      { title: 'Dependencies', items: list('Payment provider.', 'Notification service.', 'Bonus transaction history component.') },
      { title: 'Edge cases', items: list('Duplicate dispute submission.', 'Payment provider unavailable.', 'Operation was already compensated manually.') },
      { title: 'Development tasks', items: list('Design dispute data model.', 'Add create/view dispute APIs.', 'Add statuses, audit trail, and notifications.') },
    ],
    architecture: [
      { title: 'Requirements input', body: value(sourceText) },
      { title: 'Target architecture', body: value('Add dispute-service between UI, bonus-ledger, and payment-adapter. Store dispute state separately from transaction state.') },
      { title: 'API contracts', items: list('POST /bonus-disputes', 'GET /bonus-disputes/{id}', 'GET /transactions/{id}/dispute-status') },
      { title: 'Data model', items: list('dispute_id, transaction_id, reason, status, audit_events.', 'Indexes by user_id and transaction_id.', 'Audit retention at least 24 months.') },
      { title: 'Integrations', items: list('payment-adapter for transaction verification.', 'notification-service for status updates.', 'admin console for manual resolution.') },
      { title: 'NFR and security', items: list('API P95 under 400 ms.', 'PII masked in logs.', 'Every status change is traceable.') },
    ],
    development: [
      { title: 'Architecture input', body: value(sourceText) },
      { title: 'Implementation plan', items: list('Create migrations and dispute model.', 'Implement REST API and idempotency checks.', 'Add UI states for create and view flows.') },
      { title: 'Code areas', items: list('dispute-service', 'mobile loyalty UI', 'admin console', 'payment-adapter client') },
      { title: 'Observability', items: list('Metrics for creation, resolution, and errors.', 'Correlation ID across the workflow.', 'Alert on provider error spike.') },
      { title: 'Definition of Done', items: list('Contracts covered by tests.', 'Feature flag configured.', 'API documentation updated.') },
    ],
    'code-review': [
      { title: 'Development input', body: value(sourceText) },
      { title: 'Review focus', items: list('Status transition correctness.', 'Dispute creation idempotency.', 'No PII leakage in logs.') },
      { title: 'Critical checks', items: list('No two active disputes for one transaction.', 'Provider errors do not lose user request.', 'Access control is enforced on every API.') },
      { title: 'Required changes', items: list('Add duplicate-submit test.', 'Clarify payment-adapter timeout handling.', 'Check index migration on large tables.') },
    ],
    testing: [
      { title: 'Review input', body: value(sourceText) },
      { title: 'Functional tests', items: list('Create dispute for valid transaction.', 'View dispute status.', 'Receive notification after status change.') },
      { title: 'Negative tests', items: list('Duplicate dispute for the same transaction.', 'Payment provider unavailable.', 'Operation belongs to another user.') },
      { title: 'Regression', items: list('Transaction history.', 'Bonus accrual and charge flows.', 'Customer account notifications.') },
      { title: 'Test data', body: value('Transactions: successful purchase, refund, manual adjustment, operation without bonus points.') },
    ],
    release: [
      { title: 'Testing input', body: value(sourceText) },
      { title: 'Release plan', items: list('Enable feature flag for 5% of users.', 'Watch error and SLA metrics.', 'Expand rollout after 24 stable hours.') },
      { title: 'Rollback', items: list('Disable feature flag.', 'Keep API read-only for existing disputes.', 'Preserve audit for created requests.') },
      { title: 'Monitoring', items: list('dispute_create_error_rate', 'payment_adapter_timeout_rate', 'median_resolution_time') },
      { title: 'Comms', body: value('Support receives response templates and manual escalation instructions for disputed operations.') },
    ],
  };
  return {
    title: getArtifactTitle(step, locale),
    generatedAt: new Date().toISOString(),
    sections: ((locale === 'ru' ? ru : en)[step.id] || [{ title: step.label, body: value(sourceText) }]),
  };
}

function createBusinessIdeaArtifact(source, locale, useCaseIndex = 0) {
  const ruUseCases = [
    {
      idea: 'Автоматизировать обработку жалоб на ошибочные списания бонусов.',
      context: 'B2C loyalty platform: пользователи видят баланс бонусов, историю транзакций и обращения в мобильном приложении.',
      constraints: 'Интеграция с платежной системой, GDPR-совместимость, релиз через 2 месяца, обязательный аудит спорных операций.',
    },
    {
      idea: 'Добавить управление скидками и бонусами в личном кабинете клиента.',
      context: 'Клиенты хотят видеть активные скидки, доступные бонусы, сроки действия и историю изменений без обращения в поддержку.',
      constraints: 'Нужно синхронизироваться с CRM и promo engine, сохранить текущие правила лояльности и не ломать checkout.',
    },
    {
      idea: 'Отслеживать риски транзакций и отправлять уведомления о подозрительной активности.',
      context: 'Финансовые операции проходят через мобильное приложение, а пользователю важно быстро понимать, почему операция помечена как рискованная.',
      constraints: 'Требуется низкая задержка уведомлений, интеграция с risk scoring, журналирование причин и ручная эскалация.',
    },
  ];
  const enUseCases = [
    {
      idea: 'Automate handling complaints about incorrect bonus charges.',
      context: 'B2C loyalty platform where customers view bonus balance, transactions, and support requests in a mobile app.',
      constraints: 'Payment provider integration, GDPR compatibility, release in 2 months, disputed-operation audit trail.',
    },
    {
      idea: 'Add discount and bonus management to the customer account.',
      context: 'Customers need to see active discounts, available bonuses, expiration dates, and change history without contacting support.',
      constraints: 'Synchronize with CRM and promo engine, preserve current loyalty rules, and avoid checkout regressions.',
    },
    {
      idea: 'Track transaction risks and notify users about suspicious activity.',
      context: 'Financial operations happen in the mobile app, and users need clear reasons when an operation is marked risky.',
      constraints: 'Low notification latency, risk scoring integration, reason audit trail, and manual escalation path.',
    },
  ];
  const selected = (locale === 'ru' ? ruUseCases : enUseCases)[useCaseIndex] || (locale === 'ru' ? ruUseCases[0] : enUseCases[0]);
  const idea = source?.trim() || selected.idea;
  return {
    title: getArtifactTitle({ id: 'business-idea', label: locale === 'ru' ? 'Бизнес идея' : 'Business idea' }, locale),
    generatedAt: new Date().toISOString(),
    sections: locale === 'ru'
      ? [
          { title: 'Бизнес-идея', body: idea },
          { title: 'Контекст продукта', body: selected.context },
          { title: 'Ограничения', body: selected.constraints },
        ]
      : [
          { title: 'Business idea', body: idea },
          { title: 'Product context', body: selected.context },
          { title: 'Constraints', body: selected.constraints },
        ],
  };
}

function getSectionEditorRows(section) {
  const text = section.items ? section.items.join('\n') : section.body || '';
  if (!text.trim()) {
    return 3;
  }
  const visualLines = text
    .split('\n')
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / 64)), 0);
  return Math.min(10, Math.max(3, visualLines + 1));
}

function getAgentPanelTitle(stepId, locale) {
  const titles = {
    en: {
      'business-idea': 'Business Idea Agent', requirements: 'Requirements Agent', architecture: 'Architecture Agent',
      development: 'Development Agent', 'code-review': 'Code Review Agent', testing: 'Testing Agent', release: 'Release Agent',
    },
    ru: {
      'business-idea': 'Агент бизнес-идеи', requirements: 'Агент требований', architecture: 'Агент архитектуры',
      development: 'Агент разработки', 'code-review': 'Агент код-ревью', testing: 'Агент тестирования', release: 'Агент релиза',
    },
  };
  return titles[locale]?.[stepId] || stepId;
}

function ArtifactPreview({ artifact, emptyText, onChange, validationPulse }) {
  if (!artifact) {
    return <div className="artifact-empty">{emptyText}</div>;
  }
  const handleSectionChange = (index, value, field) => {
    const sections = artifact.sections.map((section, sectionIndex) => {
      if (sectionIndex !== index) {
        return section;
      }
      if (field === 'items') {
        return {
          ...section,
          items: value.split('\n'),
        };
      }
      return {
        ...section,
        body: value,
      };
    });
    onChange?.({ ...artifact, sections });
  };
  return (
    <div className={`artifact-preview sections-${artifact.sections.length}`}>
      {artifact.sections.map((section, index) => (
        <div className="result-section" key={section.title}>
          <h3>{section.title}</h3>
          <textarea
            key={`${section.title}-${validationPulse || 0}`}
            className={`artifact-editor ${validationPulse && !(section.items ? section.items.join('\n') : section.body || '').trim() ? 'validation-pulse' : ''}`}
            value={section.items ? section.items.join('\n') : section.body || ''}
            onChange={(event) => handleSectionChange(index, event.target.value, section.items ? 'items' : 'body')}
            rows={getSectionEditorRows(section)}
          />
        </div>
      ))}
    </div>
  );
}

function App() {
  const [activeTab, setActiveTab] = useState('business-idea');
  const [focusedStage, setFocusedStage] = useState(null);
  const [stageMotion, setStageMotion] = useState(STAGE_MOTION);
  const [linearTimingSupported] = useState(() => supportsLinearTimingFunction());
  const [apiStatus, setApiStatus] = useState('checking');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [aiRunsOpen, setAiRunsOpen] = useState(false);
  const [locale, setLocale] = useState(() => readStoredValue('ai-pdlc-locale', 'en', ['en', 'ru']));
  const [theme, setTheme] = useState(() => readStoredValue('ai-pdlc-theme', 'dark', ['light', 'dark']));
  const [mobileFontScale, setMobileFontScale] = useState(readStoredMobileFontScale);
  const [requirementArtifact, setRequirementArtifact] = useState(null);
  const [requirementConfirmed, setRequirementConfirmed] = useState(false);
  const [requirementAnalyzing, setRequirementAnalyzing] = useState(false);
  const [requirementsNotes, setRequirementsNotes] = useState('');
  const [architectureNotes, setArchitectureNotes] = useState('');
  const [buildNotes, setBuildNotes] = useState('');
  const [testingNotes, setTestingNotes] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [releaseNotes, setReleaseNotes] = useState('');
  const [stageInputs, setStageInputs] = useState(() => ({
    'business-idea': artifactToText(createBusinessIdeaArtifact('', locale, 1)),
  }));
  const [stageArtifacts, setStageArtifacts] = useState(() => ({
    'business-idea': createBusinessIdeaArtifact('', locale, 1),
  }));
  const [stageAnalysis, setStageAnalysis] = useState({});
  const [stageWorking, setStageWorking] = useState(null);
  const [releaseDeployed, setReleaseDeployed] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);
  const [validationPulse, setValidationPulse] = useState(null);
  const [expandedArtifact, setExpandedArtifact] = useState(false);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isNarrowScreen, setIsNarrowScreen] = useState(false);
  const touchStartRef = useRef(null);
  const metricsDrawerRef = useRef(null);
  const menuButtonRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const drawerWasOpenRef = useRef(false);
  const actionNoticeTimerRef = useRef(null);
  const validationPulseTimerRef = useRef(null);
  const deployTimerRef = useRef(null);
  const activeTabRef = useRef('business-idea');

  const t = useMemo(() => translations[locale], [locale]);
  const workflowSteps = useMemo(() => [
    { id: 'business-idea', label: t.tabs.businessIdea, caption: t.workflow.captions.businessIdea },
    { id: 'requirements', label: t.tabs.requirements, caption: t.workflow.captions.requirements },
    { id: 'architecture', label: t.tabs.architecture, caption: t.workflow.captions.architecture },
    { id: 'development', label: t.tabs.development, caption: t.workflow.captions.development },
    { id: 'code-review', label: t.tabs.codeReview, caption: t.workflow.captions.codeReview },
    { id: 'testing', label: t.tabs.testing, caption: t.workflow.captions.testing },
    { id: 'release', label: t.tabs.release, caption: t.workflow.captions.release },
  ], [t]);

  const activeStepIndex = Math.max(0, workflowSteps.findIndex((step) => step.id === activeTab));
  const displayedStepIndex = !isNarrowScreen && activeStepIndex === workflowSteps.length - 1
    ? workflowSteps.length - 2
    : activeStepIndex;
  const visibleStageIds = workflowSteps.slice(displayedStepIndex, displayedStepIndex + (isNarrowScreen ? 1 : 2)).map((step) => step.id);
  const highlightedStage = visibleStageIds.includes(focusedStage) ? focusedStage : activeTab;
  const activeStep = workflowSteps[activeStepIndex] || workflowSteps[0];
  const nextStep = workflowSteps[activeStepIndex + 1] || null;
  const activeInput = stageInputs[activeStep?.id] || '';
  const activeArtifact = stageArtifacts[activeStep?.id];
  const nextArtifact = nextStep ? stageArtifacts[nextStep.id] : null;
  const nextInput = nextStep ? stageInputs[nextStep.id] || '' : '';
  const isWorkingCurrent = stageWorking?.stageId === activeStep?.id;
  const anyActionWorking = Boolean(stageWorking);
  const activeSource = getStageSource(activeInput, activeArtifact);
  const canGenerateNext = Boolean(nextStep && activeSource);
  const canConfirmNext = Boolean(nextStep && (nextArtifact || nextInput.trim()));
  const uiText = locale === 'ru'
    ? {
        analysisTitle: 'Что проверить перед следующим этапом',
        analyze: 'Проанализировать',
        analyzing: 'Анализ...',
        analyzeHelp: 'Агент подскажет, чего не хватает для следующего этапа и какие риски стоит закрыть до формирования артефакта.',
        generate: `Сформировать ${formatStepText(nextStep, locale)}`,
        generating: 'Формирование...',
        generateHelp: nextStep ? `Сформировать артефакт для этапа «${nextStep.label}» и раскрыть правую панель для проверки.` : 'Следующего этапа нет.',
        confirm: `Подтвердить ${formatStepText(nextStep, locale)}`,
        nextReady: 'Готово к проверке',
        nextWaiting: 'Ожидает формирования',
        emptyArtifact: nextStep ? `Нажми «Сформировать ${nextStep.label}», чтобы получить артефакт следующего этапа.` : 'PDLC-цепочка завершена.',
        inputLabel: activeStep?.id === 'business-idea' ? 'Бизнес-идея, контекст и ограничения' : 'Входные данные, уточнения или замечания',
        inputPlaceholder: activeStep?.id === 'business-idea'
          ? 'Опиши идею простыми словами: что меняем, для кого, какие ограничения важны.'
          : 'Добавь уточнения к текущему этапу перед анализом или формированием следующего артефакта.',
        currentReady: 'Активный этап',
        finalTitle: 'PDLC завершен',
        finalDescription: 'Все этапы сформированы. Проверь метрики и релизные сигналы.',
      }
    : {
        analysisTitle: 'What to check before the next stage',
        analyze: 'Analyze',
        analyzing: 'Analyzing...',
        analyzeHelp: 'The agent will point out what is missing for the next stage and which risks should be closed before generating the artifact.',
        generate: `Generate ${formatStepText(nextStep, locale)}`,
        generating: 'Generating...',
        generateHelp: nextStep ? `Generate the artifact for "${nextStep.label}" and expand the right panel for review.` : 'There is no next stage.',
        confirm: `Confirm ${formatStepText(nextStep, locale)}`,
        nextReady: 'Ready for review',
        nextWaiting: 'Awaiting generation',
        emptyArtifact: nextStep ? `Click "Generate ${nextStep.label}" to create the next-stage artifact.` : 'The PDLC chain is complete.',
        inputLabel: activeStep?.id === 'business-idea' ? 'Business idea, context, and constraints' : 'Input data, refinements, or notes',
        inputPlaceholder: activeStep?.id === 'business-idea'
          ? 'Describe the idea in plain words: what changes, for whom, and which constraints matter.'
          : 'Add refinements for the current stage before analysis or next artifact generation.',
        currentReady: 'Active stage',
        finalTitle: 'PDLC complete',
        finalDescription: 'All stages are generated. Check metrics and release signals.',
      };

  useEffect(() => () => {
    window.clearTimeout(actionNoticeTimerRef.current);
    window.clearTimeout(validationPulseTimerRef.current);
    window.clearTimeout(deployTimerRef.current);
  }, []);

  useEffect(() => {
    window.localStorage.setItem('ai-pdlc-locale', locale);
  }, [locale]);

  useEffect(() => {
    window.localStorage.setItem('ai-pdlc-theme', theme);
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem('ai-pdlc-mobile-font-scale', String(mobileFontScale));
    document.documentElement.style.setProperty('--mobile-font-scale', mobileFontScale / 100);
    return () => document.documentElement.style.removeProperty('--mobile-font-scale');
  }, [mobileFontScale]);

  useEffect(() => {
    if (!drawerOpen) {
      if (drawerWasOpenRef.current) {
        drawerWasOpenRef.current = false;
        menuButtonRef.current?.focus();
      }
      return undefined;
    }

    drawerWasOpenRef.current = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();

    const handleDrawerKeyDown = (event) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
      }
    };

    document.addEventListener('keydown', handleDrawerKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDrawerKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!metricsOpen) {
      return undefined;
    }

    const handleOutsideMetricsClick = (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }
      if (metricsDrawerRef.current?.contains(target) || target.closest('.nav-metrics')) {
        return;
      }
      setMetricsOpen(false);
    };

    document.addEventListener('pointerdown', handleOutsideMetricsClick);
    return () => document.removeEventListener('pointerdown', handleOutsideMetricsClick);
  }, [metricsOpen]);

  useEffect(() => {
    fetch('/health')
      .then((res) => {
        if (!res.ok) {
          throw new Error('API health check failed');
        }
        return res.json();
      })
      .then(() => setApiStatus('ok'))
      .catch(() => setApiStatus('error'));
  }, []);

  useEffect(() => {
    if (!window.matchMedia) {
      setIsNarrowScreen(window.innerWidth <= 920);
      return undefined;
    }
    const media = window.matchMedia(FOLD_LAYOUT_QUERY);
    const update = () => setIsNarrowScreen(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    const activeNavigationItem = document.querySelector('.nav-top .nav-item[aria-current="step"]');
    activeNavigationItem?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [highlightedStage]);

  const statusText = apiStatus === 'ok' ? t.apiConnected : apiStatus === 'error' ? t.apiError : t.checking;
  const transitionToStage = (stepId) => {
    const fromIndex = workflowSteps.findIndex((step) => step.id === activeTabRef.current);
    const toIndex = workflowSteps.findIndex((step) => step.id === stepId);
    if (toIndex < 0) return;
    const renderedIndex = (index) => (!isNarrowScreen
      ? Math.min(index, workflowSteps.length - 2)
      : index);
    const distance = fromIndex < 0
      ? 1
      : Math.max(1, Math.abs(renderedIndex(toIndex) - renderedIndex(fromIndex)));
    // Install the curve before React changes --stage-index, so this exact jump
    // gets gentle 0.15-card edges even when it crosses several stages.
    setStageMotion(createStageMotion(DEFAULT_STAGE_MOTION, distance));
    activeTabRef.current = stepId;
    setFocusedStage(null);
    setActiveTab(stepId);
  };
  const handleRequirementAnalysisStart = () => {
    setRequirementAnalyzing(true);
    setRequirementConfirmed(false);
    transitionToStage('requirements');
  };
  const handleRequirementAnalysisComplete = (artifact) => {
    setRequirementArtifact(artifact);
    setRequirementAnalyzing(false);
    transitionToStage('requirements');
  };
  const handleRequirementConfirm = (artifact) => {
    setRequirementArtifact(artifact);
    setRequirementConfirmed(true);
    transitionToStage('requirements');
  };
  const handleTabSelect = (stepId) => {
    setAiRunsOpen(false);
    transitionToStage(stepId);
    setMetricsOpen(false);
    setExpandedArtifact(false);
    setIsAdvancing(false);
  };
  const goToStepIndex = (index) => {
    const displayIndex = !isNarrowScreen ? Math.min(index, workflowSteps.length - 2) : index;
    const target = workflowSteps[displayIndex];
    if (!target) {
      return;
    }
    transitionToStage(target.id);
    setExpandedArtifact(Boolean(stageArtifacts[workflowSteps[displayIndex + 1]?.id]));
    setIsAdvancing(false);
  };
  const goPrev = () => goToStepIndex(Math.max(0, activeStepIndex - 1));
  const goNext = () => goToStepIndex(Math.min(workflowSteps.length - 1, activeStepIndex + 1));
  const handleTouchStart = (event) => {
    if (event.target.closest?.('textarea, input, select, button, a, [contenteditable="true"]')) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };
  const handleTouchEnd = (event) => {
    if (!touchStartRef.current) {
      return;
    }
    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
    }
    touchStartRef.current = null;
  };
  const handleStageInput = (value) => {
    setStageInputs((current) => ({ ...current, [activeStep.id]: value }));
  };
  const handleNextInput = (value) => {
    if (!nextStep) {
      return;
    }
    setStageInputs((current) => ({ ...current, [nextStep.id]: value }));
  };
  const handleNextArtifactChange = (artifact) => {
    if (!nextStep) {
      return;
    }
    setStageArtifacts((current) => ({ ...current, [nextStep.id]: artifact }));
  };
  const setInputForStep = (stepId, value) => {
    setStageInputs((current) => ({ ...current, [stepId]: value }));
  };
  const setArtifactForStep = (stepId, artifact) => {
    setStageArtifacts((current) => ({ ...current, [stepId]: artifact }));
  };
  const showActionNotice = (message) => {
    window.clearTimeout(actionNoticeTimerRef.current);
    setActionNotice({ message, key: Date.now() });
    actionNoticeTimerRef.current = window.setTimeout(() => setActionNotice(null), 5000);
  };
  const explainUnavailableGeneration = (step, followingStep) => {
    showActionNotice(followingStep
      ? (locale === 'ru'
        ? `\u0412\u0432\u0435\u0434\u0438\u0442\u0435 \u0434\u0430\u043d\u043d\u044b\u0435 \u0432 \u0442\u0435\u043a\u0443\u0449\u0438\u0439 \u0431\u043b\u043e\u043a \u00ab${step?.label || ''}\u00bb \u043f\u0435\u0440\u0435\u0434 \u0433\u0435\u043d\u0435\u0440\u0430\u0446\u0438\u0435\u0439 \u0430\u0440\u0442\u0435\u0444\u0430\u043a\u0442\u0430 \u00ab${followingStep.label}\u00bb.`
        : `Enter data in the current \u201c${step?.label || ''}\u201d block before generating ${followingStep.label}.`)
      : (locale === 'ru'
        ? 'PDLC-\u0446\u0435\u043f\u043e\u0447\u043a\u0430 \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u0430: \u0441\u043b\u0435\u0434\u0443\u044e\u0449\u0435\u0433\u043e \u044d\u0442\u0430\u043f\u0430 \u043d\u0435\u0442.'
        : 'The PDLC chain is complete; there is no next stage.'));
  };
  const pulseEmptyStageFields = (stepId) => {
    window.clearTimeout(validationPulseTimerRef.current);
    setValidationPulse((current) => ({ stageId: stepId, token: (current?.token || 0) + 1 }));
    validationPulseTimerRef.current = window.setTimeout(
      () => setValidationPulse(null),
      VALIDATION_PULSE_SECONDS * VALIDATION_PULSE_REPETITIONS * 1000 + 100
    );
  };
  const analyzeStep = (step, followingStep) => {
    if (!step || anyActionWorking) {
      return;
    }
    setStageWorking({ stageId: step.id, action: 'analyze' });
    window.setTimeout(() => {
      setStageAnalysis((current) => ({
        ...current,
        [step.id]: locale === 'ru'
          ? [
              followingStep ? `Для этапа «${followingStep.label}» нужен проверяемый входной артефакт.` : 'Следующего этапа нет.',
              'Проверь ограничения, зависимости и критерии приемки до формирования.',
              'Если контекст неполный, добавь уточнение в левую панель.',
            ]
          : [
              followingStep ? `The "${followingStep.label}" stage needs a reviewable input artifact.` : 'There is no next stage.',
              'Check constraints, dependencies, and acceptance criteria before generation.',
              'If the context is incomplete, add a refinement in the left panel.',
            ],
      }));
      setStageWorking((current) => (
        current?.stageId === step.id && current.action === 'analyze' ? null : current
      ));
    }, 650);
  };
  const generateNextForStep = (step, followingStep) => {
    if (anyActionWorking) {
      return;
    }
    if (!step || !followingStep) {
      explainUnavailableGeneration(step, followingStep);
      return;
    }
    const source = getStageSource(stageInputs[step.id], stageArtifacts[step.id]);
    if (!source) {
      explainUnavailableGeneration(step, followingStep);
      pulseEmptyStageFields(step.id);
      return;
    }
    const clickedIndex = workflowSteps.findIndex((candidate) => candidate.id === step.id);
    if (!isNarrowScreen && clickedIndex === displayedStepIndex + 1) {
      transitionToStage(step.id);
    } else if (isNarrowScreen && clickedIndex !== activeStepIndex) {
      transitionToStage(step.id);
    }
    setStageWorking({ stageId: step.id, action: 'generate' });
    setExpandedArtifact(true);
    window.setTimeout(() => {
      setStageArtifacts((current) => ({
        ...current,
        [followingStep.id]: createStageArtifact(followingStep, source, locale),
      }));
      setStageWorking((current) => (
        current?.stageId === step.id && current.action === 'generate' ? null : current
      ));
    }, 750);
  };
  const deployRelease = (step) => {
    if (!step || step.id !== 'release' || anyActionWorking) return;
    const source = getStageSource(stageInputs[step.id], stageArtifacts[step.id]);
    if (!source) {
      showActionNotice(locale === 'ru'
        ? 'Введите данные в текущий блок «Релиз» перед деплоем.'
        : 'Enter data in the current “Release” block before deployment.');
      pulseEmptyStageFields(step.id);
      return;
    }
    window.clearTimeout(deployTimerRef.current);
    setReleaseDeployed(false);
    setStageWorking({ stageId: 'release', action: 'deploy' });
    deployTimerRef.current = window.setTimeout(() => {
      setStageWorking((current) => (
        current?.stageId === 'release' && current.action === 'deploy' ? null : current
      ));
      setReleaseDeployed(true);
      showActionNotice(locale === 'ru'
        ? 'Деплой релиза завершён в демо-режиме. Для production по-прежнему требуется подтверждение.'
        : 'Release deployment completed in demo mode. Production approval is still required.');
    }, 750);
  };
  const confirmNextForStep = (index) => {
    const followingStep = workflowSteps[index + 1];
    if (!followingStep) {
      return;
    }
    const artifact = stageArtifacts[followingStep.id]
      || createManualArtifact(followingStep, stageInputs[followingStep.id] || '', locale);
    if (!artifact && !(stageInputs[followingStep.id] || '').trim()) {
      return;
    }
    setStageArtifacts((current) => ({ ...current, [followingStep.id]: artifact }));
    setStageInputs((current) => ({ ...current, [followingStep.id]: artifactToText(artifact) }));
    setExpandedArtifact(false);
    goToStepIndex(index + 1);
  };
  const handleAnalyzeStage = () => {
    if (!activeStep || anyActionWorking) {
      return;
    }
    setStageWorking({ stageId: activeStep.id, action: 'analyze' });
    window.setTimeout(() => {
      setStageAnalysis((current) => ({
        ...current,
        [activeStep.id]: locale === 'ru'
          ? [
              nextStep ? `Для этапа «${nextStep.label}» нужен проверяемый входной артефакт.` : 'Следующего этапа нет.',
              'Проверь ограничения, зависимости и критерии приемки до формирования.',
              'Если контекст неполный, добавь уточнение в левую панель.',
            ]
          : [
              nextStep ? `The "${nextStep.label}" stage needs a reviewable input artifact.` : 'There is no next stage.',
              'Check constraints, dependencies, and acceptance criteria before generation.',
              'If the context is incomplete, add a refinement in the left panel.',
            ],
      }));
      setStageWorking((current) => (
        current?.stageId === activeStep.id && current.action === 'analyze' ? null : current
      ));
    }, 650);
  };
  const handleGenerateNext = () => {
    if (anyActionWorking) {
      return;
    }
    if (!nextStep || !canGenerateNext) {
      explainUnavailableGeneration(activeStep, nextStep);
      if (activeStep) pulseEmptyStageFields(activeStep.id);
      return;
    }
    setStageWorking({ stageId: activeStep.id, action: 'generate' });
    setExpandedArtifact(true);
    window.setTimeout(() => {
      setStageArtifacts((current) => ({
        ...current,
        [nextStep.id]: createStageArtifact(nextStep, activeSource, locale),
      }));
      setStageWorking((current) => (
        current?.stageId === activeStep.id && current.action === 'generate' ? null : current
      ));
    }, 750);
  };
  const handleConfirmNext = () => {
    if (!nextStep || !canConfirmNext || isAdvancing) {
      return;
    }
    const artifactToConfirm = nextArtifact || createManualArtifact(nextStep, nextInput, locale);
    setStageArtifacts((current) => ({
      ...current,
      [nextStep.id]: artifactToConfirm,
    }));
    setStageInputs((current) => ({
      ...current,
      [nextStep.id]: artifactToText(artifactToConfirm),
    }));
    setIsAdvancing(true);
    window.setTimeout(() => {
      transitionToStage(nextStep.id);
      setExpandedArtifact(false);
      setIsAdvancing(false);
    }, 1050);
  };

  const renderStagePair = (step, index) => {
    const followingStep = workflowSteps[index + 1] || null;
    const stepInput = stageInputs[step.id] || '';
    const stepArtifact = stageArtifacts[step.id];
    const followingArtifact = followingStep ? stageArtifacts[followingStep.id] : null;
    const followingInput = followingStep ? stageInputs[followingStep.id] || '' : '';
    const working = stageWorking?.stageId === step.id;
    const analyzing = working && stageWorking.action === 'analyze';
    const generating = working && stageWorking.action === 'generate';
    const canGenerate = Boolean(followingStep && getStageSource(stepInput, stepArtifact));
    const canGoForward = Boolean(followingStep && (followingArtifact || followingInput.trim()));
    const slideText = locale === 'ru'
      ? {
          inputLabel: step.id === 'business-idea' ? 'Бизнес-идея, контекст и ограничения' : 'Входные данные, уточнения или замечания',
          inputPlaceholder: step.id === 'business-idea'
            ? 'Опиши идею простыми словами: что меняем, для кого, какие ограничения важны.'
            : 'Добавь уточнения к текущему этапу перед анализом или формированием следующего артефакта.',
          analyze: 'Проанализировать',
          analyzing: 'Анализ...',
          analyzeHelp: 'Агент подскажет, чего не хватает для следующего этапа.',
          generate: `Сформировать ${formatStepText(followingStep, locale)}`,
          generating: 'Формирование...',
          generateHelp: followingStep ? `Сформировать артефакт для этапа «${followingStep.label}».` : 'Следующего этапа нет.',
          back: 'Назад',
          next: 'Далее',
          active: 'Активный этап',
          nextReady: 'Готово к проверке',
          nextWaiting: 'Ожидает формирования',
          emptyArtifact: followingStep ? `Можно ввести данные вручную или нажать «Сформировать ${followingStep.label}».` : 'PDLC-цепочка завершена.',
          finalTitle: 'PDLC завершен',
          finalDescription: 'Все этапы сформированы.',
        }
      : {
          inputLabel: step.id === 'business-idea' ? 'Business idea, context, and constraints' : 'Input data, refinements, or notes',
          inputPlaceholder: step.id === 'business-idea'
            ? 'Describe the idea in plain words: what changes, for whom, and which constraints matter.'
            : 'Add refinements for the current stage before analysis or next artifact generation.',
          analyze: 'Analyze',
          analyzing: 'Analyzing...',
          analyzeHelp: 'The agent will point out what is missing for the next stage.',
          generate: `Generate ${formatStepText(followingStep, locale)}`,
          generating: 'Generating...',
          generateHelp: followingStep ? `Generate the artifact for "${followingStep.label}".` : 'There is no next stage.',
          back: 'Back',
          next: 'Next',
          active: 'Active stage',
          nextReady: 'Ready for review',
          nextWaiting: 'Awaiting generation',
          emptyArtifact: followingStep ? `Enter data manually or click "Generate ${followingStep.label}".` : 'The PDLC chain is complete.',
          finalTitle: 'PDLC complete',
          finalDescription: 'All stages are generated.',
        };

    return (
      <section
        className={`stage-pair ${followingArtifact ? 'artifact-expanded' : 'awaiting-next-artifact'}`}
        aria-label={step.label}
      >
        <div className="stage-card current-stage-card">
          <div className="stage-agent-strip">
            <div className="stage-agent-copy">
              <strong className="icon-label"><EmojiIcon icon={getSectionIcon(step.id)} />{getAgentPanelTitle(step.id, locale)}</strong>
              <span>{step.caption}</span>
            </div>
          </div>

          {step.id === 'business-idea' && (
            <div className="use-case-group span-2">
              {[
                locale === 'ru'
                  ? 'Автоматизировать обработку жалоб на ошибочные списания бонусов.'
                  : 'Automate handling complaints about incorrect bonus charges.',
                locale === 'ru'
                  ? 'Добавить управление скидками и бонусами в личном кабинете клиента.'
                  : 'Add discount and bonus management to the customer account.',
                locale === 'ru'
                  ? 'Отслеживать риски транзакций и отправлять уведомления о подозрительной активности.'
                  : 'Track transaction risks and notify about suspicious activity.',
              ].map((text, useCaseIndex) => (
                <button
                  key={text}
                  type="button"
                  className="btn btn-secondary btn-compact"
                  onClick={() => setInputForStep(step.id, text)}
                >
                  Use Case {useCaseIndex + 1}
                </button>
              ))}
            </div>
          )}

          <div className="form-group stage-main-input">
            <label htmlFor={`${step.id}-input`}>{slideText.inputLabel}</label>
            <textarea
              key={`${step.id}-input-${validationPulse?.stageId === step.id ? validationPulse.token : 0}`}
              className={validationPulse?.stageId === step.id && !stepInput.trim() ? 'validation-pulse' : ''}
              id={`${step.id}-input`}
              value={stepInput}
              onChange={(event) => setInputForStep(step.id, event.target.value)}
              placeholder={slideText.inputPlaceholder}
              rows={8}
            />
          </div>

          {stageAnalysis[step.id] && (
            <div className="stage-analysis-note">
              <h3>{locale === 'ru' ? 'Что проверить перед следующим этапом' : 'What to check before the next stage'}</h3>
              <ul>
                {stageAnalysis[step.id].map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}

        </div>

        <div className={`stage-card next-stage-card ${followingArtifact ? 'is-ready' : 'is-awaiting'}`}>
          <div className="stage-agent-strip">
            <div className="stage-agent-copy">
              <strong className="icon-label"><EmojiIcon icon={followingStep ? getSectionIcon(followingStep.id) : APP_ICONS.devOpsAgent} />{followingStep ? getAgentPanelTitle(followingStep.id, locale) : slideText.finalTitle}</strong>
              <span>{followingStep ? followingStep.caption : slideText.finalDescription}</span>
            </div>
          </div>

          {followingArtifact ? (
            <ArtifactPreview
              artifact={followingArtifact}
              emptyText={slideText.emptyArtifact}
              onChange={(artifact) => followingStep && setArtifactForStep(followingStep.id, artifact)}
            />
          ) : (
            <div className="form-group next-draft-input">
              <label htmlFor={`${followingStep?.id || 'final'}-draft`}>
                {followingStep ? getAgentPanelTitle(followingStep.id, locale) : slideText.finalTitle}
              </label>
              <textarea
                id={`${followingStep?.id || 'final'}-draft`}
                value={followingInput}
                onChange={(event) => followingStep && setInputForStep(followingStep.id, event.target.value)}
                placeholder={slideText.emptyArtifact}
                rows={10}
              />
            </div>
          )}
        </div>

        <div className="stage-flow-footer">
          <button type="button" className="btn btn-secondary flow-back" onClick={goPrev} disabled={index === 0}>
            {slideText.back}
          </button>
          <button
            type="button"
            className="btn btn-secondary action-with-help flow-analyze"
            onClick={() => analyzeStep(step, followingStep)}
            disabled={anyActionWorking}
            aria-busy={analyzing || undefined}
          >
            {analyzing ? <span className="btn-spinner" aria-hidden="true" /> : null}
            <span>{analyzing ? slideText.analyzing : slideText.analyze}</span>
            <small>{slideText.analyzeHelp}</small>
          </button>
          <button
            type="button"
            className="btn btn-primary action-with-help flow-generate"
            onClick={() => generateNextForStep(step, followingStep)}
            disabled={anyActionWorking}
            aria-disabled={!canGenerate || undefined}
            aria-busy={generating || undefined}
          >
            {generating ? <span className="btn-spinner" aria-hidden="true" /> : null}
            <span>{generating ? slideText.generating : slideText.generate}</span>
            <small>{slideText.generateHelp}</small>
          </button>
          <button
            type="button"
            className="btn btn-primary flow-next"
            onClick={() => confirmNextForStep(index)}
            disabled={!canGoForward}
          >
            {slideText.next}
          </button>
        </div>
      </section>
    );
  };

  const renderStagePanel = (step, index) => {
    const followingStep = workflowSteps[index + 1] || null;
    const stepInput = stageInputs[step.id] || '';
    const stepArtifact = stageArtifacts[step.id];
    const displayedArtifact = stepArtifact || createStageArtifact(step, stepInput, locale, false);
    const working = stageWorking?.stageId === step.id;
    const analyzing = working && stageWorking.action === 'analyze';
    const generating = working && stageWorking.action === 'generate';
    const deploying = working && stageWorking.action === 'deploy';
    const canGenerate = Boolean(followingStep && getStageSource(stepInput, stepArtifact));
    const canMoveToThisStep = index === 0 || Boolean(getStageSource(stepInput, stepArtifact));
    const inputLabel = step.id === 'business-idea'
      ? (locale === 'ru' ? 'Бизнес-идея, контекст и ограничения' : 'Business idea, context, and constraints')
      : (locale === 'ru' ? 'Входные данные, уточнения или замечания' : 'Input data, refinements, or notes');
    const inputPlaceholder = step.id === 'business-idea'
      ? (locale === 'ru'
        ? 'Опиши идею простыми словами: что меняем, для кого, какие ограничения важны.'
        : 'Describe the idea in plain words: what changes, for whom, and which constraints matter.')
      : (locale === 'ru'
        ? 'Добавь уточнения к текущему этапу перед анализом или формированием следующего артефакта.'
        : 'Add refinements for the current stage before analysis or next artifact generation.');
    const actionText = locale === 'ru'
      ? {
          analyze: 'Проанализировать',
          analyzing: 'Анализ...',
          generate: `Сформировать ${formatStepText(followingStep, locale)}`,
          generating: 'Формирование...',
          back: 'Назад',
          next: 'Далее',
          active: 'Активный этап',
          ready: 'Готово к переходу',
          waiting: 'Ожидает входа',
          complete: 'Финальный этап',
          deploy: 'Деплой',
          deploying: 'Деплой…',
          deployed: 'Задеплоено',
        }
      : {
          analyze: 'Analyze',
          analyzing: 'Analyzing...',
          generate: `Generate ${formatStepText(followingStep, locale)}`,
          generating: 'Generating...',
          back: 'Back',
          next: 'Next',
          active: 'Active stage',
          ready: 'Ready to enter',
          waiting: 'Awaiting input',
          complete: 'Final stage',
          deploy: 'Deploy',
          deploying: 'Deploying…',
          deployed: 'Deployed',
        };
    const statusText = step.id === highlightedStage
      ? actionText.active
      : canMoveToThisStep ? actionText.ready : actionText.waiting;
    const contextButtonText = locale === 'ru' ? 'Контекст' : 'Context';
    const useCaseOptions = [
      locale === 'ru'
        ? 'Автоматизировать обработку жалоб на ошибочные списания бонусов.'
        : 'Automate handling complaints about incorrect bonus charges.',
      locale === 'ru'
        ? 'Добавить управление скидками и бонусами в личном кабинете клиента.'
        : 'Add discount and bonus management to the customer account.',
      locale === 'ru'
        ? 'Отслеживать риски транзакций и отправлять уведомления о подозрительной активности.'
        : 'Track transaction risks and notify about suspicious activity.',
    ];

    return (
      <section className="stage-card stage-panel-card" aria-label={step.label}>
        <div className="stage-agent-strip">
          <div className="stage-agent-copy">
            <strong className="icon-label"><EmojiIcon icon={getSectionIcon(step.id)} />{getAgentPanelTitle(step.id, locale)}</strong>
          </div>
          {step.id === 'business-idea' ? (
            <div className="panel-context-actions use-case-group">
              {useCaseOptions.map((text, useCaseIndex) => (
                <button
                  key={text}
                  type="button"
                  className="btn btn-secondary btn-compact context-action"
                  aria-pressed={stepInput === artifactToText(createBusinessIdeaArtifact('', locale, useCaseIndex))}
                  onClick={() => {
                    const artifact = createBusinessIdeaArtifact(text, locale, useCaseIndex);
                    setInputForStep(step.id, artifactToText(artifact));
                    setArtifactForStep(step.id, artifact);
                  }}
                >
                  Use Case {useCaseIndex + 1}
                </button>
              ))}
            </div>
          ) : (
            <div className="panel-context-actions">
              <button type="button" className="btn btn-secondary btn-compact context-action">
                {contextButtonText}
              </button>
            </div>
          )}
        </div>

        <div className={`stage-panel-footer ${index === 0 ? 'no-back' : ''} ${index === workflowSteps.length - 1 ? 'no-forward' : ''}`}>
          <div className="stage-ai-actions" aria-label={locale === 'ru' ? 'Действия ИИ' : 'AI actions'}>
            <button
              type="button"
              className="btn btn-secondary action-with-help flow-analyze"
              onClick={() => analyzeStep(step, followingStep)}
              title={actionText.analyze}
              aria-label={actionText.analyze}
              disabled={anyActionWorking}
              aria-busy={analyzing || undefined}
            >
              {analyzing ? <span className="btn-spinner" aria-hidden="true" /> : null}
              <span className="action-label-full">{analyzing ? actionText.analyzing : actionText.analyze}</span>
              <span className="action-label-mobile" aria-hidden="true">
                {analyzing ? (locale === 'ru' ? 'Анализ…' : 'Working…') : (locale === 'ru' ? 'Анализ' : 'Analyze')}
              </span>
            </button>
            {followingStep && (
              <button
                type="button"
                className="btn btn-primary action-with-help flow-generate"
                onClick={() => generateNextForStep(step, followingStep)}
                title={actionText.generate}
                aria-label={actionText.generate}
                disabled={anyActionWorking}
                aria-disabled={!canGenerate || undefined}
                aria-busy={generating || undefined}
              >
                {generating ? <span className="btn-spinner" aria-hidden="true" /> : null}
                <span className="action-label-full">{generating ? actionText.generating : actionText.generate}</span>
                <span className="action-label-mobile" aria-hidden="true">
                  {generating ? (locale === 'ru' ? 'Создание…' : 'Working…') : (locale === 'ru' ? 'Создать' : 'Generate')}
                </span>
              </button>
            )}
            {!followingStep && step.id === 'release' && (
              <button
                type="button"
                className="btn btn-primary action-with-help flow-generate flow-deploy"
                onClick={() => deployRelease(step)}
                title={actionText.deploy}
                aria-label={actionText.deploy}
                disabled={anyActionWorking}
                aria-busy={deploying || undefined}
                data-advisory={!getStageSource(stepInput, stepArtifact) || undefined}
              >
                {deploying ? <span className="btn-spinner" aria-hidden="true" /> : null}
                <span className="action-label-full">
                  {deploying ? actionText.deploying : releaseDeployed ? actionText.deployed : actionText.deploy}
                </span>
                <span className="action-label-mobile" aria-hidden="true">
                  {deploying ? actionText.deploying : releaseDeployed ? actionText.deployed : actionText.deploy}
                </span>
              </button>
            )}
            {!followingStep && step.id !== 'release' && <span className="stage-footer-spacer stage-generate-spacer" aria-hidden="true" />}
          </div>
          <div className="stage-nav-actions" aria-label={locale === 'ru' ? 'Навигация по этапам' : 'Stage navigation'}>
            {index > 0 ? (
              <button type="button" className="btn btn-transition flow-back" onClick={goPrev}>
                {actionText.back}
              </button>
            ) : <span className="stage-footer-spacer stage-back-spacer" aria-hidden="true" />}
            {index < workflowSteps.length - 1 ? (
              <button type="button" className="btn btn-transition flow-next" onClick={goNext}>
                {actionText.next}
              </button>
            ) : <span className="stage-footer-spacer stage-next-spacer" aria-hidden="true" />}
          </div>
        </div>

        <div className="stage-panel-body" tabIndex="0" aria-label={locale === 'ru' ? 'Поля артефакта' : 'Artifact fields'}>
          <ArtifactPreview
            artifact={displayedArtifact}
            emptyText={inputPlaceholder}
            onChange={(artifact) => {
              setArtifactForStep(step.id, artifact);
              setInputForStep(step.id, artifactHasContent(artifact) ? artifactToText(artifact) : '');
            }}
            validationPulse={validationPulse?.stageId === step.id ? validationPulse.token : 0}
          />

          {stageAnalysis[step.id] && (
            <div className="stage-analysis-note">
              <h3>{locale === 'ru' ? 'Что проверить перед следующим этапом' : 'What to check before the next stage'}</h3>
              <ul>
                {stageAnalysis[step.id].map((item) => <li key={item}>{item}</li>)}
              </ul>
            </div>
          )}
        </div>

      </section>
    );
  };

  return (
    <div
      className="app"
      data-theme={theme}
      style={{
        '--stage-transition': `${stageMotion.totalSeconds}s`,
        '--stage-navigation-transition': `${stageMotion.totalSeconds}s`,
        '--stage-motion-easing': linearTimingSupported ? stageMotion.easing : stageMotion.fallbackEasing,
        '--validation-pulse-cycle': `${VALIDATION_PULSE_SECONDS}s`,
        '--validation-pulse-iterations': VALIDATION_PULSE_REPETITIONS,
      }}
    >
      {actionNotice && (
        <div key={actionNotice.key} className="action-notice" role="status">
          <span>{actionNotice.message}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            aria-label={locale === 'ru' ? 'Закрыть уведомление' : 'Close notification'}
          >
            &times;
          </button>
        </div>
      )}
      <header className="app-header">
        <button
          ref={menuButtonRef}
          type="button"
          className={`menu-button ${drawerOpen ? 'active' : ''}`}
          aria-label={t.menu}
          aria-expanded={drawerOpen}
          aria-controls="settings-drawer"
          onClick={() => setDrawerOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>

        <div className="app-brand-copy">
          <h1><EmojiIcon icon={APP_ICONS.app} /> AI PDLC Platform</h1>
          <p>
            <span>v{APP_VERSION}</span>
          </p>
        </div>

        <div className="header-spacer" />

        <div className={`api-status ${apiStatus}`} title={statusText}>
          <span className="status-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>

        <SegmentedControl
          label={t.language}
          value={locale}
          onChange={setLocale}
          options={[
            { value: 'ru', label: t.russian },
            { value: 'en', label: t.english },
          ]}
        />

        <SegmentedControl
          label={t.theme}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: t.lightIcon, title: t.light },
            { value: 'dark', label: t.darkIcon, title: t.dark },
          ]}
        />

      </header>

      <Navigation
        activeTab={aiRunsOpen ? null : highlightedStage}
        setActiveTab={handleTabSelect}
        labels={t.tabs}
        variant="top"
        steps={workflowSteps}
        metricsLabel={t.tabs.metrics}
        metricsOpen={metricsOpen}
        onToggleMetrics={() => {
          setAiRunsOpen(false);
          setMetricsOpen((value) => !value);
        }}
        aiRunsOpen={aiRunsOpen}
        onToggleAiRuns={() => {
          setMetricsOpen(false);
          setAiRunsOpen((value) => !value);
        }}
      />

      <div
        className={`drawer-overlay ${drawerOpen ? 'visible' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />

      <aside
        id="settings-drawer"
        className={`drawer ${drawerOpen ? 'open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={t.menu}
        aria-hidden={!drawerOpen}
        inert={!drawerOpen ? '' : undefined}
      >
        <div className="drawer-header">
          <button ref={drawerCloseRef} type="button" className="drawer-close" aria-label={t.close} onClick={() => setDrawerOpen(false)}>
            &times;
          </button>
          <div className="drawer-logo">
            <EmojiIcon icon={APP_ICONS.app} className="drawer-logo-icon" />
            <div>
              <strong>{t.menu}</strong>
              <span>v{APP_VERSION}</span>
            </div>
          </div>
        </div>

        <section className="drawer-section">
          <p className="drawer-section-title">{t.settings}</p>
          <div className="drawer-setting-row">
            <span>{t.language}</span>
            <SegmentedControl
              label={t.language}
              value={locale}
              onChange={setLocale}
              options={[
                { value: 'ru', label: t.russian },
                { value: 'en', label: t.english },
              ]}
            />
          </div>
          <div className="drawer-setting-row">
            <span>{t.theme}</span>
            <SegmentedControl
              label={t.theme}
              value={theme}
              onChange={setTheme}
              options={[
                { value: 'light', label: t.lightIcon, title: t.light },
                { value: 'dark', label: t.darkIcon, title: t.dark },
              ]}
            />
          </div>
          <div className="drawer-setting-row">
            <span>{t.mobileFontSize}</span>
            <StepSlider
              id="mobile-font-scale"
              label={t.mobileFontSize}
              value={mobileFontScale}
              onChange={setMobileFontScale}
              steps={MOBILE_FONT_SCALE_STEPS}
              formatValue={(value) => `${value}%`}
              ariaValueText={(value) => `${value}%`}
            />
          </div>
        </section>
      </aside>

      <main className="app-content">
        <div
          className="stage-carousel"
          hidden={aiRunsOpen}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div
            className="stage-train"
            style={{
              '--stage-count': workflowSteps.length,
              '--stage-index': displayedStepIndex,
              '--stage-visible': isNarrowScreen ? 1 : 2,
            }}
          >
            {workflowSteps.map((step, index) => (
              <div
                className={`stage-slide ${step.id === highlightedStage ? 'active' : ''} ${index === displayedStepIndex ? 'stage-current' : ''} ${index === displayedStepIndex + 1 ? 'stage-next' : ''}`}
                key={step.id}
                aria-hidden={!visibleStageIds.includes(step.id)}
                inert={!visibleStageIds.includes(step.id) ? '' : undefined}
                onFocusCapture={() => { if (visibleStageIds.includes(step.id)) setFocusedStage(step.id); }}
                onPointerDownCapture={() => { if (visibleStageIds.includes(step.id)) setFocusedStage(step.id); }}
              >
                {renderStagePanel(step, index)}
              </div>
            ))}
          </div>
        </div>
        <PlatformWorkspace locale={locale} initialPrompt={stageInputs['business-idea'] || ''} hidden={!aiRunsOpen} />
      </main>

      <div
        className={`metrics-overlay ${metricsOpen ? 'open' : ''}`}
        onClick={() => setMetricsOpen(false)}
        aria-hidden={!metricsOpen}
      >
        <aside
          ref={metricsDrawerRef}
          className={`metrics-drawer ${metricsOpen ? 'open' : ''}`}
          aria-label={t.tabs.metrics}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="metrics-close"
            aria-label={locale === 'ru' ? 'Закрыть метрики' : 'Close metrics'}
            onClick={() => setMetricsOpen(false)}
          >
            &times;
          </button>
          <MetricsDemoPanel locale={locale} />
          <div className="stage-governance-panel">
            <LLMLimits labels={t.limits} />
          </div>
        </aside>
      </div>

      <footer className="app-footer">
        <p>AI PDLC v{APP_VERSION}</p>
      </footer>
    </div>
  );
}

export default App;
