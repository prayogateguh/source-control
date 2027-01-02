const SLICE = 6;

export async function settle(cx, steps) {
  for (;;) {
    const until = Date.now() + SLICE;
    do {
      const step = steps.next();
      if (step.done) return step.value;
    } while (Date.now() < until);
    await cx.sleep(0);
  }
}
