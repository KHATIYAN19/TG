export const ageText = ({ ageMin, ageMax }) =>
  ageMin === null || ageMax === null ? "" : ageMin === ageMax ? `Age ${ageMin}` : `Ages ${ageMin}–${ageMax}`;
