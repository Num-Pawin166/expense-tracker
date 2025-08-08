// public/app.js
async function api(path, opts={}) {
  const res = await fetch(path, Object.assign({ credentials: 'same-origin', headers: {'Content-Type':'application/json'} }, opts));
  return res.json();
}

function $(id){ return document.getElementById(id); }

async function init() {
  const me = await api('/api/me');
  if (me.username) showTracker(me.username);
  attachListeners();
  await loadTransactions();
}

function attachListeners(){
  $('btnRegister').onclick = async () => {
    const u = $('usernameInput').value.trim();
    const p = $('passwordInput').value;
    const r = await api('/api/register', {method:'POST', body: JSON.stringify({username:u,password:p})});
    $('authMsg').textContent = r.ok ? 'ลงทะเบียนสำเร็จ' : (r.error||'ผิดพลาด');
  };
  $('btnLogin').onclick = async () => {
    const u = $('usernameInput').value.trim();
    const p = $('passwordInput').value;
    const r = await api('/api/login', {method:'POST', body: JSON.stringify({username:u,password:p})});
    if (r.ok) showTracker(r.username);
    else $('authMsg').textContent = r.error || 'ผิดพลาด';
  };
  $('btnLogout').onclick = async () => {
    await api('/api/logout', {method:'POST'});
    location.reload();
  };
  $('btnAdd').onclick = async () => {
    const payload = {
      type: $('type').value,
      amount: parseFloat($('amount').value),
      category: $('category').value,
      note: $('note').value,
      date: $('date').value || new Date().toISOString().slice(0,10)
    };
    const r = await api('/api/transactions', {method:'POST', body: JSON.stringify(payload)});
    $('transMsg').textContent = r.ok ? 'บันทึกแล้ว' : (r.error||'ผิดพลาด');
    await loadTransactions();
  };
}

function showTracker(username){
  $('auth').style.display = 'none';
  $('tracker').style.display = 'block';
  $('username').textContent = username;
  $('btnLogout').style.display = 'inline-block';
}

async function loadTransactions(){
  const res = await api('/api/transactions');
  const rows = res.rows || [];
  const tbody = document.querySelector('#transTable tbody');
  tbody.innerHTML = '';
  let totalIncome = 0, totalExpense = 0;
  rows.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${r.date}</td><td>${r.type}</td><td>${r.amount.toLocaleString()}</td><td>${r.category||''}</td><td>${r.note||''}</td><td><button data-id="${r.id}">ลบ</button></td>`;
    tbody.appendChild(tr);
    if (r.type === 'income') totalIncome += Number(r.amount);
    else totalExpense += Number(r.amount);
  });
  document.getElementById('summary').textContent = `รวมรายรับ: ${totalIncome.toLocaleString()} บาท | รวมรายจ่าย: ${totalExpense.toLocaleString()} บาท | ยอดคงเหลือ: ${(totalIncome-totalExpense).toLocaleString()} บาท`;

  // attach delete handlers
  tbody.querySelectorAll('button').forEach(btn => {
    btn.onclick = async () => {
      const id = btn.dataset.id;
      const ok = confirm('ลบรายการจริงหรือไม่?');
      if (!ok) return;
      await api('/api/transactions/' + id, { method: 'DELETE' });
      await loadTransactions();
    };
  });
}

init();
