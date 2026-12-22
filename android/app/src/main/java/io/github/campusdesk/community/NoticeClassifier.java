package io.github.campusdesk.community;

import java.text.Normalizer;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.DateTimeException;
import java.util.Locale;
import java.util.regex.Pattern;
import java.util.regex.Matcher;

/** Pure, local-only classifier. Output consists exclusively of enums and an optional date. */
final class NoticeClassifier {
    static final class Result {
        final String category, detail, dueDate;
        Result(String c, String d, String date) { category=c; detail=d; dueDate=date; }
    }
    private static String clean(CharSequence x) {
        if (x == null) return "";
        // Do not truncate a large/possibly aggregated message and accidentally miss a secret.
        if (x.length() > 1500) return "";
        return Normalizer.normalize(x.toString(), Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
    }
    private static boolean has(String s, String... words) {
        for(String w : words) if(s.contains(w)) return true;
        return false;
    }
    static Result classify(CharSequence title, CharSequence message, LocalDate today) {
        String body=clean(message), t=clean(title);
        if (body.trim().isEmpty() || (title != null && title.length()>1500)) return null;
        String s=t+"\n"+body;
        // Reject login/authentication, financial transactions, and security messages altogether.
        // No OTP detection extracts codes; nothing from the original message is returned.
        if (has(s,"验证码","验证代码","校验码","动态码","动态口令","动态密码","登录码","登陆码",
                "安全码","授权码","认证码","激活码","短信验证","身份验证","身份核验","口令",
                "密码","登录","登陆","注册","登入","重置","认证链接","勿泄露","勿告诉","切勿告知",
                "不要告诉","请勿告知","请勿泄露","请勿转发","otp","one-time","one time",
                "verification code","authentication","security code","passcode","login","sign in",
                "银行","银行卡","信用卡","借记卡","账户余额","余额变动","转账","转入","交易成功","交易验证码",
                "付款码","支付码","支付密码","支付宝","微信支付","payment confirmation","bank account")) return null;
        // Screen advertisements and unrecognized personal messages out. Require actionable context.
        if (has(s,"领券","优惠券","限时抢购","推广","抽奖")) return null;
        if (has(s,"取件码","请取件","待取件","请领取快递","快递已到","快递到达","快递已放",
                "包裹已到","包裹到达","包裹已放","包裹待","快件已到","快件已放","快件到达",
                "取件通知","请凭取件","请及时取","请尽快取","驿站取件",
                "已入驿站","已入柜","已存入快递柜","请到丰巢","已存至丰巢")
                && (has(s,"快递","快件","包裹","取件","驿站","丰巢"))) {
            String d=has(s,"菜鸟")?"cainiao":has(s,"顺丰","sf express")?"sf":has(s,"京东")?"jd":
                    has(s,"圆通")?"yto":has(s,"中通")?"zto":has(s,"申通")?"sto":
                    has(s,"韵达")?"yunda":has(s,"邮政","ems")?"ems":"general";
            return new Result("delivery",d,date(body,today));
        }
        boolean campus=has(s,"校园","学校","学院","大学","校务","教务","学生","宿舍","寝室","教学","学习通","课程通知","课表","班级通知","考试通知");
        boolean fee=has(s,"缴费","欠费","交费","缴纳","充值提醒","缴款","费用提醒","电费","水费");
        if (campus && fee) {
            String d=has(s,"学费")?"tuition":has(s,"电费")?"electricity":has(s,"水费")?"water":
                    has(s,"校园卡","一卡通")?"campus_card":has(s,"宿舍","住宿费","寝室")?"dorm":"general";
            return new Result("fee",d,date(body,today));
        }
        if (campus && has(s,"课程通知","课表调整","课程调整","停课","调课","补课","改课","教室变更",
                "上课时间","上课地点","考试安排","考试时间","考试通知","考场","作业","提交","课堂通知","教学通知",
                "开课通知","课程安排","教室调整","教室更改","上课提醒")) {
            String d=has(s,"停课","调课","补课","改课","课表调整","课程调整","上课时间")?"schedule_change":
                    has(s,"作业","提交")?"assignment":has(s,"考试","考场")?"exam":
                    has(s,"教室","上课地点")?"classroom":"general";
            return new Result("course",d,date(body,today));
        }
        return null;
    }

    // Only dates explicitly associated with a deadline/appointment cue, never digit runs.
    private static final Pattern DATE=Pattern.compile("(?:请于|请在|截止(?:日期|时间)?(?:为|[:：])?|截至(?:日期|时间)?(?:为|[:：])?|将于|定于|考试时间[:：]?|上课时间[:：]?|补课时间[:：]?|缴费期限[:：]?|取件期限[:：]?|缴费时间[:：]?|领取时间[:：]?|取件时间[:：]?|领取截止[:：]?|于)\\s*(?:(\\d{4})\\s*[年./-]\\s*)?(\\d{1,2})\\s*[月./-]\\s*(\\d{1,2})(?:日|号|(?=\\s|$|[，。,:：；]))");
    private static final Pattern REL=Pattern.compile("(?:请于|请在|截止(?:到|至)?|截至|将于|定于|于|考试时间[:：]?|上课时间[:：]?|缴费期限[:：]?)\\s*(今天|今日|明天|明日|后天)");
    static String date(String body, LocalDate today) {
        LocalDate found=null;
        Matcher m=DATE.matcher(body);
        while(m.find()) {
            try {
                boolean explicit=m.group(1)!=null;
                int y=explicit?Integer.parseInt(m.group(1)):today.getYear();
                LocalDate d=LocalDate.of(y,Integer.parseInt(m.group(2)),Integer.parseInt(m.group(3)));
                if(!explicit && d.isBefore(today.minusDays(1))) d=d.plusYears(1);
                if(d.isBefore(today.minusDays(1)) || d.isAfter(today.plusDays(explicit?365:90))) continue;
                if(found!=null && !found.equals(d)) return null;
                found=d;
            } catch(DateTimeException|NumberFormatException ignored) {}
        }
        m=REL.matcher(body);
        while(m.find()) {
            String rel=m.group(1);
            LocalDate d=today.plusDays(rel.equals("后天")?2:rel.startsWith("明")?1:0);
            if(found!=null && !found.equals(d)) return null;
            found=d;
        }
        return found==null?null:found.format(DateTimeFormatter.ISO_LOCAL_DATE);
    }
}
