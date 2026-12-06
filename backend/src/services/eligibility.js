export function academicEligibility(student, drive) {
  const reasons = [];
  const matches = (values, id) => !values.length || values.some(value => String(value?._id ?? value) === String(id));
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

export function applicationEligibility(student, drive, { now, alreadyApplied = false, policyBlocked = false }) {
  const result = (status, reason) => ({ status, reasons: reason ? [reason] : [] });
  if (alreadyApplied) return result('ALREADY_APPLIED', 'An application already exists for this drive');
  if (drive.opensAt > now) return result('NOT_OPEN', 'The application window has not opened');
  if (drive.deadline <= now) return result('CLOSED', 'The application deadline has passed');
  if (!student) return result('PROFILE_REQUIRED', 'Complete your academic profile');
  if (student.verification !== 'VERIFIED') return result('VERIFICATION_PENDING', 'Academic profile verification is required');
  if (policyBlocked) return result('NOT_ELIGIBLE', 'The college policy restricts further applications after an accepted offer');
  const reasons = academicEligibility(student, drive);
  return { status: reasons.length ? 'NOT_ELIGIBLE' : 'ELIGIBLE', reasons };
}
