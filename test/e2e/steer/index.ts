// Stands in for a plugin such as oh-my-opencode-slim, which switches the model in the same hook as pstack.
export default {
  id: "steer",
  async setup(ctx: any) {
    await ctx.session.hook("retry", async (event: any) => {
      if (event.model.id !== "steered") return;
      await ctx.session.switchModel({ sessionID: event.sessionID, model: { providerID: "beta", id: "ok-seat" } });
      event.decision = { retry: true, delay: 0 };
    });
  },
};
