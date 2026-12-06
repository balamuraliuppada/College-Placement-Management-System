export function academicEligibility(student, drive) {
  const reasons = [];
  const matches = (values, id) => !values.length || values.some(value => String(value) === String(id));
  const skills = new Set(student.skills.map(skill => skill.toLowerCase()));
  if (!student.user?.active) reasons.push('Student account is inactive');
  if (student.verification !== 'VERIFIED') reasons.push('Profile verification is pending or rejected');
  if (!matches(drive.departments, student.department?._id ?? student.department)) reasons.push('Department is outside eligibility criteria');
  if (!matches(drive.batches, student.batch?._id ?? student.batch)) reasons.push('Batch is outside eligibility criteria');
  if (student.cgpa < drive.minCgpa) reasons.push('CGPA is below the minimum');
  if (student.backlogs > drive.maxBacklogs) reasons.push('Active backlogs exceed the limit');
  if (student.ssc < drive.minSsc) reasons.push('SSC percentage is below the minimum');
  if (student.intermediate < drive.minIntermediate) reasons.push('Intermediate percentage is below the minimum');
  if (drive.skills.some(skill => !skills.has(skill.toLowerCase()))) reasons.push('Required skills are missing');
  return reasons;
}
