// The arcade that frames the game may put this object on the page. Everywhere else it is missing.
interface PlayToEarn { start(): void; coin(): void; task(): void; end(): void }
declare global { interface Window { PlayToEarn?: PlayToEarn } }

let open = false;
/** Reports each round once: end() only follows a start(), and nothing is reported between rounds. */
export const earn = {
  start() { if (open) this.end(); open = true; window.PlayToEarn?.start(); },
  coin() { if (open) window.PlayToEarn?.coin(); },
  task() { if (open) window.PlayToEarn?.task(); },
  end() { if (open) { open = false; window.PlayToEarn?.end(); } },
};
