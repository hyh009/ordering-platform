/**
 * What a simulator port throws when the assistant side refuses a card action
 * the runner had already checked and sent.
 *
 * The runner checks the card the way the real card's buttons do, so a refusal
 * after that is a defect in the check, not an assistant failure: it ends the
 * conversation as `error`, not `assistant_error`.
 */
export class SimulatorDecisionRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SimulatorDecisionRefused';
  }
}
