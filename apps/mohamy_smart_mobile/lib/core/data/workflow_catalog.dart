import '../models/legal_models.dart';

class WorkflowStepDef {
  const WorkflowStepDef({
    required this.index,
    required this.title,
    required this.description,
  });
  final int index;
  final String title;
  final String description;
}

abstract final class WorkflowCatalog {
  static List<AiWorkflow> workflowsForCase(String caseId, int pointCost) =>
      <AiWorkflow>[
        AiWorkflow(
          id: 'workflow-defense-$caseId',
          caseId: caseId,
          title: 'إعداد مذكرة دفاع',
          description: 'إنشاء مذكرة دفاع شاملة بناءً على وقائع القضية المذكورة',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 5,
          iconName: 'bolt',
        ),
        AiWorkflow(
          id: 'workflow-claim-$caseId',
          caseId: caseId,
          title: 'إعداد صحيفة دعوى',
          description: 'إنشاء صحيفة دعوى كاملة مع كافة الأسانيد القانونية',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 8,
          iconName: 'description',
        ),
        AiWorkflow(
          id: 'workflow-appeal-$caseId',
          caseId: caseId,
          title: 'صحيفة طعن بالنقض',
          description: 'إعداد صحيفة طعن بالنقض طبقاً لآخر الأحكام القضائية',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 7,
          iconName: 'gavel',
        ),
        AiWorkflow(
          id: 'workflow-complaint-$caseId',
          caseId: caseId,
          title: 'شكوى رسمية',
          description: 'إعداد شكوى رسمية موجهة للجهات المختصة',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 6,
          iconName: 'warning',
        ),
        AiWorkflow(
          id: 'workflow-ruling-$caseId',
          caseId: caseId,
          title: 'تحليل حكم',
          description: 'تحليل الحكم وتقييم العيوب القانونية لفرص الاستئناف',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 5,
          iconName: 'analytics',
        ),
        AiWorkflow(
          id: 'workflow-warning-$caseId',
          caseId: caseId,
          title: 'إنذار رسمي',
          description: 'إعداد إنذار بالصيغة القانونية الصحيحة عبر المحضرين',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 4,
          iconName: 'fact_check',
        ),
        AiWorkflow(
          id: 'workflow-execution-$caseId',
          caseId: caseId,
          title: 'طلب تنفيذي',
          description: 'إعداد عريضة طلب تنفيذي لمسودة الحكم الصادر',
          pointCost: pointCost,
          status: AiWorkflowStatus.available,
          progress: 0,
          stepCount: 4,
          iconName: 'task',
        ),
      ];

  // Steps definition dictionary
  static final Map<String, List<WorkflowStepDef>> workflowSteps = {
    'defense-memo': const [
      WorkflowStepDef(
        index: 1,
        title: 'التحليل القانوني',
        description: 'استخلاص الوقائع ومطابقتها قانونياً',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'الدفوع',
        description: 'استخراج الدفوع الإجرائية والموضوعية والمستندية',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'الطلبات',
        description: 'صياغة الطلبات النهائية الموجهة للمحكمة',
      ),
      WorkflowStepDef(
        index: 4,
        title: 'المذكرة النهائية',
        description: 'تجميع المذكرة وصياغتها بالكامل',
      ),
    ],
    'preparing-statement-of-claims': const [
      WorkflowStepDef(
        index: 1,
        title: 'نوع الدعوى',
        description: 'تحديد التصنيف الدقيق للدعوى القضائية',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'الأطراف',
        description: 'بيانات المدعي والمدعى عليه في الخصومة',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'الموضوع',
        description: 'تحديد عنوان ومحور النزاع الرئيسي',
      ),
      WorkflowStepDef(
        index: 4,
        title: 'الوقائع',
        description: 'الصياغة الواقعية المنظمة للأحداث',
      ),
      WorkflowStepDef(
        index: 5,
        title: 'الأساس القانوني',
        description: 'الأسانيد والمواد القانونية المنظمة للنزاع',
      ),
      WorkflowStepDef(
        index: 6,
        title: 'الطلبات',
        description: 'تحديد الطلبات الرئيسية والفرعية المدعى بها',
      ),
      WorkflowStepDef(
        index: 7,
        title: 'الصحيفة',
        description: 'تجميع صحيفة الدعوى متكاملة ومعدّة للطباعة',
      ),
    ],
    'appeal-brief': const [
      WorkflowStepDef(
        index: 1,
        title: 'بيانات الحكم',
        description: 'إدخال معلومات المحكمة ومنطوق الحكم الصادر',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'تحليل الأسباب',
        description: 'استخراج عيوب التدليل والقصور في الحكم',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'أوجه الطعن',
        description: 'صياغة أسباب الطعن بالاستئناف بالنقاط',
      ),
      WorkflowStepDef(
        index: 4,
        title: 'الطلبات',
        description: 'تحديد الطلبات الختامية في الاستئناف',
      ),
      WorkflowStepDef(
        index: 5,
        title: 'السند القانوني',
        description: 'الأسانيد والمواد القانونية التي تدعم الطعن',
      ),
      WorkflowStepDef(
        index: 6,
        title: 'صحيفة الاستئناف',
        description: 'تجميع صحيفة الاستئناف متكاملة ومعدّة للطباعة',
      ),
    ],
    'admin-complaint': const [
      WorkflowStepDef(
        index: 1,
        title: 'بيانات الجهة والأساس',
        description: 'تحديد الجهة الإدارية والأساس القانوني',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'سرد الوقائع',
        description: 'تفصيل وقائع الشكوى بالتسلسل الزمني',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'تحليل المخالفات',
        description: 'تحديد المخالفات الإدارية المرتكبة',
      ),
      WorkflowStepDef(
        index: 4,
        title: 'صياغة الطلبات',
        description: 'تحديد طلبات المتظلم الإدارية والمالية',
      ),
      WorkflowStepDef(
        index: 5,
        title: 'الشكوى النهائية',
        description: 'تجميع الشكوى النهائية متكاملة ومعدّة للطباعة',
      ),
    ],
    'ruling-analysis': const [
      WorkflowStepDef(
        index: 1,
        title: 'منطوق الحكم',
        description: 'تحليل منطوق الحكم والقرارات الصادرة',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'أسباب الحكم',
        description: 'دراسة تسبيب الحيثيات والحجج القانونية',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'تقييم العيوب',
        description: 'تقييم الثغرات والعيوب المؤثرة في الحكم',
      ),
      WorkflowStepDef(
        index: 4,
        title: 'خلاصة الطعن',
        description: 'تقييم فرص قبول الطعن والتوصيات النهائية',
      ),
    ],
    'legal-warning': const [
      WorkflowStepDef(
        index: 1,
        title: 'تصنيف الإنذار',
        description: 'تحديد نوع ومضمون الإنذار ومحله',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'صياغة المتن',
        description: 'صياغة تفاصيل الإنذار والمهلة الممنوحة للوفاء',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'الإنذار النهائي',
        description: 'تجميع الإنذار بصيغته النهائية المعدة للمحضرين',
      ),
    ],
    'exec-request': const [
      WorkflowStepDef(
        index: 1,
        title: 'تصنيف الطلب',
        description: 'تحديد تصنيف الطلب والمستند التنفيذي والجهة',
      ),
      WorkflowStepDef(
        index: 2,
        title: 'صياغة المبررات',
        description: 'كتابة أسباب ومبررات طلب التنفيذ العاجل',
      ),
      WorkflowStepDef(
        index: 3,
        title: 'الطلب النهائي',
        description: 'تجميع طلب التنفيذ بصيغته النهائية وطلبات الحجز',
      ),
    ],
  };
}
