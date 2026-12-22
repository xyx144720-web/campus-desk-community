package io.github.campusdesk.community;
import java.time.LocalDate;
public class NoticeClassifierTest {
    private static final LocalDate TODAY=LocalDate.of(2030,12,22);
    private static int tests=0;
    private static void expected(String title,String body,String category,String detail,String due){
        tests++;
        NoticeClassifier.Result r=NoticeClassifier.classify(title,body,TODAY);
        if(r==null||!category.equals(r.category)||!detail.equals(r.detail)||
                (due==null?r.dueDate!=null:!due.equals(r.dueDate)))
            throw new AssertionError("positive fixture #"+tests);
    }
    private static void reject(String title,String body){
        tests++;
        if(NoticeClassifier.classify(title,body,TODAY)!=null)throw new AssertionError("negative fixture #"+tests);
    }
    public static void main(String[] args) {
        expected("菜鸟","您的包裹已到驿站，请于12月24日取件，取件码000000。","delivery","cainiao","2030-12-24");
        expected("顺丰速运","您的快件已到，请尽快取件。","delivery","sf",null);
        expected("京东物流","您的快递已放入驿站，领取截止12月25日。","delivery","jd","2030-12-25");
        expected("邮政EMS","包裹到达，请及时取件。","delivery","ems",null);
        expected("校务通知","学校课程调整，请于明天前确认。","course","schedule_change","2030-12-23");
        expected("学院教务","课程考试通知：考试时间12月28日，务必到场。","course","exam","2030-12-28");
        expected("学院课程通知","作业提交截止日期为2031年1月3日。","course","assignment","2031-01-03");
        expected("学习通","课堂通知：教室变更。","course","classroom",null);
        expected("学校通知","学费缴费截止12月31日，请办理。","fee","tuition","2030-12-31");
        expected("学校宿舍","寝室电费欠费，请于今天前缴费。","fee","electricity","2030-12-22");
        expected("校园卡","校园卡充值提醒。","fee","campus_card",null);
        expected("校务通知","宿舍水费欠费，请于1月2日缴纳。","fee","water","2031-01-02");
        expected("学院","作业提交截止12月23日或将于12月24日，请确认。","course","assignment",null);
        expected("学院","考试通知：考试时间2030年2月30日。","course","exam",null);
        expected("学院","考试通知：考试时间12月1日。","course","exam",null);
        reject("平台","验证码 123456，请勿泄露");
        reject("驿站","您的取件码是123456，登录验证码654321");
        reject("校园缴费","短信验证代码123456，缴费提醒");
        reject("校园卡","支付密码123456，请勿告知");
        reject("银行","学校缴费提示，交易成功");
        reject("学校通知","课程安排，点击链接登录认证");
        reject("物流","OTP verification code 123456. 包裹已到");
        reject("学校","不要告诉他人，作业提交");
        reject("学校","验证码");
        reject("朋友","明天吃饭吗");
        reject("朋友","今天有空吗来驿站");
        reject("驿站","兼职招聘欢迎咨询");
        reject("快递","限时抢购，包裹已到");
        reject("网店","账户欠费");
        reject("个人","明天考试记得带书");
        reject("校园","课程介绍，新生欢迎使用");
        reject("物流","   ");
        reject("物流",null);
        reject("物流","包裹已到"+"x".repeat(1600)+"验证码");
        // Output contains no text, sender, code, URL or amount; DTO has exactly three fields.
        if(NoticeClassifier.Result.class.getDeclaredFields().length!=3)throw new AssertionError("unexpected classifier fields");
        tests++;
        System.out.println("PASS "+tests+" synthetic classifier checks");
    }
}
