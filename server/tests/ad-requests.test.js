import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase, provisionAdmin } from '../src/database.js';
import { createApp } from '../src/app.js';

test('advertising request form saves an inquiry that an admin can view', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(),'lomi-ad-inquiries-'));
  const db = openDatabase(path.join(directory,'test.sqlite'));
  const oldEmail=process.env.ADMIN_EMAIL, oldPassword=process.env.ADMIN_PASSWORD;
  let server;
  try {
    process.env.ADMIN_EMAIL='ad-admin@example.org';
    process.env.ADMIN_PASSWORD='long-admin-ad-test-password-2026';
    provisionAdmin(db);
    server=createApp(db).listen(0,'127.0.0.1');
    await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
    const base=`http://127.0.0.1:${server.address().port}`;
    const requestData={
      company:'Lomi Test Company',name:'Test Customer',email:'test@example.org',
      website_url:'',placement:'homepage',
      message:'We want to test the advertising inquiry submission and admin dashboard.',
      consent:true,website:'',
    };
    const posted=await fetch(base+'/api/advertise',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(requestData),
    });
    assert.equal(posted.status,202);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM ad_requests').get().total,1);

    const unauthorized=await fetch(base+'/api/admin/ad-requests');
    assert.equal(unauthorized.status,401);

    const loggedIn=await fetch(base+'/api/admin/login',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:'ad-admin@example.org',password:process.env.ADMIN_PASSWORD}),
    });
    assert.equal(loggedIn.status,200);
    const cookie=(loggedIn.headers.get('set-cookie')||'').split(';')[0];
    assert.match(cookie,/^lomi_admin=[a-f0-9]{64}$/);
    const list=await fetch(base+'/api/admin/ad-requests',{headers:{Cookie:cookie}});
    assert.equal(list.status,200);
    const data=await list.json();
    assert.equal(data.items.length,1);
    assert.equal(data.items[0].company,requestData.company);
    assert.equal(data.items[0].email,requestData.email);
    assert.equal(data.items[0].placement,requestData.placement);

    // Honeypot data is accepted as a spam deterrent, but never saved.
    const spam=await fetch(base+'/api/advertise',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...requestData,website:'filled-hidden-field'}),
    });
    assert.equal(spam.status,202);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM ad_requests').get().total,1);
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    if(oldEmail===undefined)delete process.env.ADMIN_EMAIL;else process.env.ADMIN_EMAIL=oldEmail;
    if(oldPassword===undefined)delete process.env.ADMIN_PASSWORD;else process.env.ADMIN_PASSWORD=oldPassword;
    db.close();
    fs.rmSync(directory,{recursive:true,force:true});
  }
});
