/**
 * Minimum age to register (owner decision O-4, D-087). Registration requires an explicit
 * confirmation, enforced on the server; the confirmation and the age confirmed are stored on
 * the profile. It is a self-declaration: no date of birth is collected.
 */
export const MINIMUM_AGE = 16;

export const AGE_CONFIRMATION_MESSAGE = `You must be at least ${MINIMUM_AGE} to join HanziQuest`;
