package io.github.campusdesk.community;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.Context;
import android.content.ComponentName;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.net.URL;
import java.util.concurrent.atomic.AtomicReference;
import javax.net.ssl.HttpsURLConnection;

/** One endpoint, explicit pairing probe, foreground manual send, and background JobScheduler retry. */
public final class SyncJob extends JobService {
    static final int ID=104271;
    private static final Object SEND_LOCK=new Object();
    private static final AtomicReference<Run> MANUAL=new AtomicReference<>(), PROBE=new AtomicReference<>();
    private volatile Run jobRun;
    static final class Run{
        volatile boolean cancelled;
        volatile HttpsURLConnection connection;
        void cancel(){cancelled=true;HttpsURLConnection c=connection;if(c!=null)c.disconnect();}
    }
    static void cancel(Context c){
        Run run=MANUAL.get();if(run!=null)run.cancel();
        Run probe=PROBE.get();if(probe!=null)probe.cancel();
        JobScheduler j=c.getSystemService(JobScheduler.class);if(j!=null)j.cancel(ID);
    }
    static boolean manualRunning(){return MANUAL.get()!=null;}
    static boolean probing(){return PROBE.get()!=null;}
    static void schedule(Context c,boolean manual){
        if(manual){syncNow(c);return;}
        Store s=new Store(c);
        if(!s.paired()||s.queue().length()==0||!s.auto()||!MainActivity.hasAccess(c)||manualRunning())return;
        JobScheduler j=c.getSystemService(JobScheduler.class);
        if(j==null)return;
        // Do not reset a pending/active retry on every notification.
        if(j.getPendingJob(ID)!=null)return;
        JobInfo info=new JobInfo.Builder(ID,new ComponentName(c,SyncJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(60000L,JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .setMinimumLatency(1500L).build();
        if(j.schedule(info)!=JobScheduler.RESULT_SUCCESS)s.status("系统未安排同步，稍后手动重试。");
    }
    static void syncNow(Context c){
        Context app=c.getApplicationContext();
        Store s=new Store(app);
        if(!s.paired()||s.queue().length()==0)return;
        Run run=new Run();
        if(!MANUAL.compareAndSet(null,run))return;
        JobScheduler j=app.getSystemService(JobScheduler.class);if(j!=null)j.cancel(ID);
        s.status("立即同步中…");
        new Thread(()->{
            try{send(app,true,run);}finally{
                MANUAL.compareAndSet(run,null);
                if(!run.cancelled&&new Store(app).auto())schedule(app,false);
            }
        },"campus-notify-manual").start();
    }
    @Override public boolean onStartJob(JobParameters p){
        Run run=new Run();jobRun=run;
        new Thread(()->{
            boolean retry=false;
            try {retry=send(this,false,run);}
            finally {
                if(jobRun==run&&!run.cancelled){Store s=new Store(this);jobFinished(p,(retry||s.queue().length()>0)&&s.paired()&&s.auto()&&MainActivity.hasAccess(this));}
                if(jobRun==run)jobRun=null;
            }
        },"campus-notify-sync").start();
        return true;
    }
    @Override public boolean onStopJob(JobParameters p){
        Run run=jobRun;if(run!=null)run.cancel();jobRun=null;
        Store s=new Store(this);return s.paired()&&s.auto()&&MainActivity.hasAccess(this);
    }
    private static boolean current(Context c,Store s,int g,Run run,boolean manual){
        return !run.cancelled&&s.generation()==g&&(manual||(s.auto()&&MainActivity.hasAccess(c)));
    }
    private static HttpsURLConnection open(Store.Pairing pairing,byte[] data) throws Exception{
        HttpsURLConnection c=(HttpsURLConnection)new URL(ServerOrigin.endpoint(pairing.origin)).openConnection();
        c.setInstanceFollowRedirects(false);c.setRequestMethod("POST");
        c.setConnectTimeout(10000);c.setReadTimeout(15000);
        c.setRequestProperty("Authorization","Bearer "+pairing.token);
        c.setRequestProperty("Content-Type","application/json; charset=utf-8");
        c.setRequestProperty("Accept","application/json");
        c.setDoOutput(true);c.setFixedLengthStreamingMode(data.length);
        return c;
    }
    private static JSONObject readJson(HttpsURLConnection c,boolean error) throws Exception{
        String type=c.getContentType();
        if(type==null||!type.toLowerCase(java.util.Locale.ROOT).contains("application/json"))throw new java.io.IOException("Unexpected type");
        ByteArrayOutputStream b=new ByteArrayOutputStream();
        try(InputStream input=error?c.getErrorStream():c.getInputStream()){
            if(input==null)throw new java.io.IOException("No response");
            byte[] buf=new byte[1024];int n;
            while((n=input.read(buf))!=-1){if(b.size()+n>8192)throw new java.io.IOException("Response limit");b.write(buf,0,n);}
        }
        return new JSONObject(new String(b.toByteArray(),StandardCharsets.UTF_8));
    }
    private static boolean send(Context ctx,boolean manual,Run run){
        synchronized(SEND_LOCK){
            Store s=new Store(ctx);int gen=s.generation();
            if(!current(ctx,s,gen,run,manual))return false;
            Store.Pairing pairing=s.pairing();
            if(pairing==null){if(s.paired()&&s.generation()==gen){s.syncResult(gen,"配对码无法解密");s.rejectPair(gen);}return false;}
            if(pairing.generation!=gen)return false;
            int sent=0;
            for(int i=0;i<5&&current(ctx,s,gen,run,manual);i++){
                JSONArray batch=s.batch();
                if(batch.length()==0){s.status(sent>0?"已同步 "+sent+" 条（含去重），在校园台查看。":"没有待同步消息");return false;}
                HttpsURLConnection c=null;
                try {
                    byte[] data=new JSONObject().put("events",batch).toString().getBytes(StandardCharsets.UTF_8);
                    c=open(pairing,data);run.connection=c;
                    if(!current(ctx,s,gen,run,manual))return false;
                    s.syncResult(gen,"正在发送…");
                    try(java.io.OutputStream output=c.getOutputStream()){output.write(data);}
                    int code=c.getResponseCode();
                    if(!current(ctx,s,gen,run,manual))return false;
                    if(code==401||code==403){s.syncResult(gen,"HTTP "+code+" · 凭证无效");s.rejectPair(gen);return false;}
                    if(code!=200){
                        s.syncResult(gen,"HTTP "+code+" · 未完成，保留队列");
                        s.status(code==404?"校园台消息功能尚未上线，保留待同步消息。":
                                code==429?"同步频繁，稍后重试。":"同步暂未完成，消息仍留在手机。");
                        if(code>=400&&code<500&&code!=408&&code!=429){if(s.generation()==gen)s.auto(false);return false;}
                        return true;
                    }
                    Object ack=readJson(c,false).opt("accepted");
                    if(!(ack instanceof Number)||((Number)ack).doubleValue()!=batch.length()){
                        s.syncResult(gen,"HTTP 200 · 未收到整批确认");s.status("未收到整批确认，保留待同步消息。");return true;
                    }
                    if(!current(ctx,s,gen,run,manual))return false;
                    s.acknowledge(batch,gen);sent+=batch.length();
                    s.syncResult(gen,"HTTP 200 · 已确认 "+sent+" 条（含去重）");
                }catch(Exception ignored){
                    if(!current(ctx,s,gen,run,manual))return false;
                    s.syncResult(gen,"网络、TLS 或响应格式错误");
                    s.status("网络或同步暂不可用，已保留待同步消息。");return true;
                }finally{if(c!=null)c.disconnect();run.connection=null;}
            }
            if(!current(ctx,s,gen,run,manual))return false;
            s.status("已同步 "+sent+" 条（含去重），在校园台查看。");
            return s.queue().length()>0;
        }
    }

    /** Explicit only; sends no event or message and does not touch queue or server records. */
    static void checkPair(Context ctx){
        Context app=ctx.getApplicationContext();Store s=new Store(app);
        if(!s.paired())return;
        Run run=new Run();if(!PROBE.compareAndSet(null,run))return;
        int gen=s.generation();s.probeResult(gen,"正在检查（不上传消息）");
        new Thread(()->{
            HttpsURLConnection c=null;
            try {
                Store.Pairing pairing=s.pairing();
                if(pairing==null){if(s.generation()==gen&&s.paired()){s.syncResult(gen,"配对码无法解密");s.rejectPair(gen);}return;}
                if(pairing.generation!=gen)return;
                if(run.cancelled||s.generation()!=gen)return;
                byte[] data="{\"events\":[]}".getBytes(StandardCharsets.UTF_8);
                c=open(pairing,data);run.connection=c;
                if(run.cancelled||s.generation()!=gen)return;
                try(java.io.OutputStream output=c.getOutputStream()){output.write(data);}
                int code=c.getResponseCode();
                if(run.cancelled||s.generation()!=gen)return;
                if(code==422&&"invalid_events".equals(readJson(c,true).optString("error"))){
                    s.probeResult(gen,"连接正常 · 配对码有效（未上传消息）");
                }else if(code==401||code==403){
                    s.syncResult(gen,"配对检查 HTTP "+code+" · 凭证无效");
                    s.rejectPair(gen);
                }else{
                    s.probeResult(gen,"检查未通过 · HTTP "+code+"（未上传消息）");
                }
            }catch(Exception ignored){if(!run.cancelled&&s.generation()==gen)s.probeResult(gen,"网络或响应异常 · 未上传消息");}
            finally{if(c!=null)c.disconnect();run.connection=null;PROBE.compareAndSet(run,null);}
        },"campus-notify-pair-check").start();
    }
}
