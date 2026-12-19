interface Props { text: string; onSkip(): void; testId?: string; line?: string }
/** The spoken subtitle also provides a touch target for skipping. */
export function WorldSubtitle({text,onSkip,testId='world-subtitle',line}:Props) {
  return <aside className={`world-subtitle${text.length > 96 ? ' world-subtitle-long' : ''}`} data-testid={testId} data-line={line} aria-live="polite"><p><button type="button" className="world-subtitle-skip" onClick={onSkip} aria-label={`${text}。点击跳过当前讲解`}>{text}</button></p></aside>;
}
