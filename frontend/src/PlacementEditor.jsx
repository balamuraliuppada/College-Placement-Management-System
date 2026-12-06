import React from 'react';

export const number = (key, title, min, max, step = 'any') => ({ key, title, type: 'number', min, max, step });
export const field = (key, title, type = 'text', options = []) => ({ key, title, type, options });
export const list = (key, title) => field(key, title, 'list');
export const date = (key, title) => field(key, title, 'datetime-local');
const objectId = value => value?._id ?? value;
const timestampInput = value => {
  if (!value) return '';
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
export function Editor({ fields, record = {}, submit, cancel, title, busy }) {
  return <form className="panel" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data = {};
    for (const { key, type } of fields) {
      const value = form.get(key);
      if (type === 'multi') data[key] = form.getAll(key);
      else if (type === 'number') data[key] = Number(value);
      else if (type === 'datetime-local') data[key] = new Date(value).toISOString();
      else if (type === 'note' || type === 'file') data[key] = value;
      else if (type === 'checkbox') data[key] = form.has(key);
      else if (type === 'list') data[key] = value.split(',').map(item => item.trim()).filter(Boolean);
      else if (type === 'optional-select') data[key] = value || null;
      else if (type !== 'url' || value) data[key] = value;
    }
    submit(data);
  }}>
    <h2>{title}</h2>
    <div className="metrics">{fields.map(({ key, title, type, options, ...limits }) => <label className="field" key={key}>
      <span>{title}</span>
      {['select', 'multi', 'optional-select'].includes(type) ? <select className="form-select" name={key} multiple={type === 'multi'} required={type === 'select'} defaultValue={
        type === 'multi' ? (record[key] ?? []).map(objectId) : objectId(record[key]) ?? ''
      }>
        {type !== 'multi' && <option value="">{type === 'optional-select' ? 'Unassigned' : 'Choose…'}</option>}
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select> : ['textarea', 'note'].includes(type) ? <textarea className="form-control" rows="4" name={key} defaultValue={record[key]} required={type !== 'note'}/>
        : <input className="form-control" name={key} type={type === 'list' ? 'text' : type} {...limits}
          required={!['list', 'url', 'file', 'checkbox'].includes(type)}
          defaultValue={type === 'file' || type === 'checkbox' ? undefined : type === 'datetime-local' ? timestampInput(record[key]) : type === 'list' ? record[key]?.join(', ') : record[key]}/>}
    </label>)}</div>
    <button className="btn btn-primary" disabled={busy}>Save</button>{' '}
    <button className="btn btn-outline-secondary" type="button" onClick={cancel}>Cancel</button>
  </form>;
}

export function driveFields(catalog) {
  const options = (values, title) => (values ?? []).map(value => [value._id, title(value)]);
  const departments = options(catalog?.departments, value => value.code + ' · ' + value.name);
  const batches = options(catalog?.batches, value => value.admissionYear + '–' + value.graduationYear);
  return [field('company', 'Company', 'select', options(catalog?.companies, value => value.name)), field('title', 'Job title'),
      field('description', 'Job description', 'textarea'), field('location', 'Location'),
      field('employmentType', 'Employment', 'select', [['FULL_TIME', 'Full time'], ['INTERNSHIP', 'Internship'], ['CONTRACT', 'Contract']]),
      number('salaryLpa', 'Salary in INR LPA', 0, 1000), number('vacancies', 'Vacancies', 1, 10000, 1),
      field('departments', 'Eligible departments', 'multi', departments), field('batches', 'Eligible batches', 'multi', batches),
      number('minCgpa', 'Minimum CGPA', 0, 10), number('maxBacklogs', 'Maximum backlogs', 0, 100, 1),
      number('minSsc', 'Minimum SSC percentage', 0, 100), number('minIntermediate', 'Minimum intermediate percentage', 0, 100),
      list('skills', 'Required skills, comma-separated'), list('rounds', 'Selection rounds, comma-separated'),
      date('opensAt', 'Opens at'), date('deadline', 'Deadline'), date('driveDate', 'Drive date')];
}
