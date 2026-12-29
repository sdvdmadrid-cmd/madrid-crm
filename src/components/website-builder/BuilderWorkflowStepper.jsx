"use client";

import styles from "./website-builder.module.css";

const STEP_KEYS = [
  { id: 1, key: "setup", labelKey: "setup" },
  { id: 2, key: "generate", labelKey: "draft" },
  { id: 3, key: "customize", labelKey: "edit" },
  { id: 4, key: "preview", labelKey: "preview" },
  { id: 5, key: "publish", labelKey: "publish" },
];

const DEFAULT_LABELS = {
  setup: "Setup",
  draft: "Draft",
  edit: "Edit",
  preview: "Preview",
  publish: "Publish",
};

export default function BuilderWorkflowStepper({
  activeStep = 1,
  onStepClick,
  labels = DEFAULT_LABELS,
}) {
  const steps = STEP_KEYS.map((step) => ({
    ...step,
    label: labels[step.labelKey] || DEFAULT_LABELS[step.labelKey] || step.labelKey,
  }));

  return (
    <nav className={styles.workflowStepper} aria-label="Website builder steps">
      {steps.map((step) => {
        const isActive = step.id === activeStep;
        const isDone = step.id < activeStep;
        return (
          <button
            key={step.key}
            type="button"
            className={`${styles.workflowStep} ${isActive ? styles.workflowStepActive : ""} ${isDone ? styles.workflowStepDone : ""}`}
            onClick={() => onStepClick?.(step.id, step.key)}
            aria-current={isActive ? "step" : undefined}
          >
            <span className={styles.workflowStepNum}>{step.id}</span>
            <span className={styles.workflowStepLabel}>{step.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export { STEP_KEYS as BUILDER_WORKFLOW_STEPS };
