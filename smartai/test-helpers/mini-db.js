'use strict';
// A tiny in-memory stand-in for the database (FieldValue + makeDb), for the vm-extraction tests.
const assert = require('node:assert/strict');
const structuredCloneFn = structuredClone;
const crypto = require('node:crypto');
const FV = {
  increment: n => ({op:'inc', n}), serverTimestamp: () => new Date(),
  delete: () => ({op:'delete'}), arrayUnion: (...items) => ({op:'union',items})
};
function makeDb(seed) {
  const rows = structuredCloneFn(seed);
  let serial = 0, failUserRead = false;
  function apply(row, patch) {
    for (const [k,v] of Object.entries(patch)) {
      if (v && v.op === 'inc') row[k] = (row[k] || 0) + v.n;
      else if (v && v.op === 'delete') delete row[k];
      else if (v && v.op === 'union') row[k] = [...new Set([...(row[k] || []), ...v.items])];
      else row[k] = structuredCloneFn(v);
    }
  }
  function matches(row, filters) {
    return filters.every(([k,op,v]) => op === '==' ? row[k] === v :
      op === 'in' ? v.some(x => x === row[k] || x === null && row[k] == null) : op === '<=' ? row[k] <= v : op === '>' ? row[k] > v : op === '!=' ? row[k] !== v :
      (() => { throw new Error('Unsupported mock query operator ' + op); })());
  }
  function snap(col,id) {
    const frozen = rows[col]?.[id] ? structuredCloneFn(rows[col][id]) : null;
    return {id, exists:!!frozen, data:() => structuredCloneFn(frozen), ref:ref(col,id)};
  }
  function ref(col,id) {
    return {id,
      get:async() => {
        if (col === 'users' && failUserRead) { failUserRead = false; throw new Error('injected transient read failure'); }
        return snap(col,id);
      },
      set:async(data) => { rows[col] ||= {}; rows[col][id] = {}; apply(rows[col][id],data); },
      update:async(patch) => { assert(rows[col]?.[id], 'update must match existing doc'); apply(rows[col][id],patch); },
      updateIf:async(filter,patch) => {
        const row = rows[col]?.[id];
        if (!row || !Object.entries(filter).every(([k,v]) => v && '$ne' in Object(v)
          ? (Array.isArray(row[k]) ? !row[k].includes(v.$ne) : row[k] !== v.$ne)
          : row[k] === v)) return false;
        apply(row,patch); return true;
      },
      delete:async() => { delete rows[col][id]; }
    };
  }
  function query(col,filters=[],sort=null,lim=0) {
    return {
      where:(k,op,v) => query(col,[...filters,[k,op,v]],sort,lim),
      orderBy:(k,dir='asc') => query(col,filters,[k,dir],lim),
      limit:n => query(col,filters,sort,n),
      doc:(id) => ref(col,id || 'generated-' + (++serial)),
      add:async(data) => { const r = ref(col,'generated-' + (++serial)); await r.set(data); return r; },
      get:async() => {
        let entries = Object.entries(rows[col] || {}).filter(([,r]) => matches(r,filters));
        if (sort) entries.sort((a,b) => (a[1][sort[0]] > b[1][sort[0]] ? 1 : a[1][sort[0]] < b[1][sort[0]] ? -1 : 0) * (sort[1] === 'desc' ? -1 : 1));
        if (lim) entries = entries.slice(0,lim);
        const docs = entries.map(([id]) => snap(col,id));
        return {docs,empty:!docs.length,size:docs.length,forEach:fn=>docs.forEach(fn)};
      }
    };
  }
  return {rows, collection:col => query(col), failNextUserRead:() => {failUserRead=true;}};
}

module.exports = { FV, makeDb };
