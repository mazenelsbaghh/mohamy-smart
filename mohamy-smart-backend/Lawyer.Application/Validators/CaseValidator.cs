using FluentValidation;
using Lawyer.Application.Dtos.Case;

namespace Lawyer.Application.Validators
{
    public class CreateCaseValidator : AbstractValidator<CreateCaseDto>
    {
        public CreateCaseValidator()
        {
            RuleFor(x => x.Title)
                .NotEmpty().WithMessage("عنوان القضية مطلوب")
                .MaximumLength(200).WithMessage("عنوان القضية يجب ألا يتجاوز 200 حرف");
             RuleFor(x => x.Number)
                 .NotEmpty().WithMessage("رقم القضية مطلوب")
                 .MaximumLength(300).WithMessage("رقم القضية يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.Court)
                 .MaximumLength(300).WithMessage("اسم المحكمة يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.ClientName)
                 .NotEmpty().WithMessage("اسم العميل مطلوب")
                 .MaximumLength(200).WithMessage("اسم العميل يجب ألا يتجاوز 200 حرف");
         }
     }
 
     public class UpdateCaseDetailsValidator : AbstractValidator<UpdateCaseDetailsDto>
     {
         public UpdateCaseDetailsValidator()
         {
             RuleFor(x => x.Number).NotNull().MaximumLength(300).WithMessage("رقم القضية يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.Court).NotEmpty().WithMessage("اسم المحكمة مطلوب")
                 .MaximumLength(300).WithMessage("اسم المحكمة يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.ClientName).NotEmpty().WithMessage("اسم الموكل مطلوب")
                 .MaximumLength(200).WithMessage("اسم الموكل يجب ألا يتجاوز 200 حرف");
             RuleFor(x => x.ApponentName).NotEmpty().WithMessage("اسم الخصم مطلوب");
             RuleFor(x => x.CaseTypeIds).NotEmpty().WithMessage("اختر نوع القضية");
         }
     }

     public class UpdateCaseValidator : AbstractValidator<UpdateCaseDto>
     {
         public UpdateCaseValidator()
         {
             RuleFor(x => x.Title)
                 .NotEmpty().WithMessage("عنوان القضية مطلوب")
                 .MaximumLength(200).WithMessage("عنوان القضية يجب ألا يتجاوز 200 حرف");
             RuleFor(x => x.Number)
                 .MaximumLength(300).WithMessage("رقم القضية يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.Court)
                 .MaximumLength(300).WithMessage("اسم المحكمة يجب ألا يتجاوز 300 حرف");
             RuleFor(x => x.ClientName)
                .NotEmpty().WithMessage("اسم العميل مطلوب");
        }
    }
}
