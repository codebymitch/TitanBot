const key = (guildId) => `gleemart:${guildId}:verification-gate`;

export async function getGleeMartVerificationGate(client, guildId) {
  return (await client.db.get(key(guildId))) || null;
}

export async function setGleeMartVerificationGate(client, guildId, config) {
  await client.db.set(key(guildId), config);
  return config;
}
