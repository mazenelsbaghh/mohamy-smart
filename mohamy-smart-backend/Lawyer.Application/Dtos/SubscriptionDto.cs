using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Dtos
{
	public class SubscriptionDto
	{
        public int? ActiveSubscribers { get; set; }
        public DateOnly? PriceChangeDay { get; set; }
        public decimal? NextPrice { get; set; }
        public decimal? NextYearlyPrice { get; set; }

		public string Product { get; set; } = "AI";
		public int Id { get; set; }
		public string Name { get; set; } = default!;
		public string Features { get; set; } = string.Empty;

		public decimal Price { get; set; }
		public int AiRequestsLimit { get; set; }
		public int DurationDays { get; set; }
		public bool IsActive { get; set; }
		public bool IsPopular { get; set; }
		public bool ShowOnLanding { get; set; }
		public decimal? YearlyPrice { get; set; }
		public int? YearlyDurationDays { get; set; }
		public bool HasYearlyOption => YearlyPrice > 0 && (YearlyDurationDays ?? 365) > 0;
	}


	public class CreateSubscriptionDto
	{
		public string Product { get; set; } = "AI";
		public string Name { get; set; } = default!;
		public string Features { get; set; } = string.Empty;

		public decimal Price { get; set; }
		public int AiRequestsLimit { get; set; }
		public int DurationDays { get; set; }
		public bool IsPopular { get; set; }
		public bool ShowOnLanding { get; set; }
		public decimal? YearlyPrice { get; set; }
		public int? YearlyDurationDays { get; set; }
	}

	public class UpdateSubscriptionDto
	{
        public bool ChangeSchedule { get; set; }
        public DateOnly? PriceChangeDay { get; set; }
        public decimal? NextPrice { get; set; }
        public decimal? NextYearlyPrice { get; set; }

		public string? Name { get; set; }
		public string? Features { get; set; }
		public decimal? Price { get; set; }
		public int? AiRequestsLimit { get; set; }
		public int? DurationDays { get; set; }
		public bool? IsActive { get; set; }
		public bool? IsPopular { get; set; }
		public bool? ShowOnLanding { get; set; }
		private decimal? _yearlyPrice;
		[System.Text.Json.Serialization.JsonIgnore]
		public bool YearlyPriceSpecified { get; private set; }
		public decimal? YearlyPrice
		{
			get => _yearlyPrice;
			set { _yearlyPrice = value; YearlyPriceSpecified = true; }
		}
		public int? YearlyDurationDays { get; set; }
	}

	public class LawyerSubscriptionDto
	{
		public string Product { get; set; } = "AI";
		public Guid LawyerSubscriptionId { get; set; }
		public int SubscriptionId { get; set; }
		public Guid LawyerId { get; set; }
		public string LawyerName { get; set; } = string.Empty;
		public string PlanName { get; set; } = string.Empty;
		public decimal Price { get; set; }
		public bool IsTrial { get; set; }
		public bool IsPaid { get; set; }
		public DateTime StartDate { get; set; }
		public DateTime EndDate { get; set; }
		public int UsedAiRequests { get; set; }
		public int Limit { get; set; }
		public bool IsActive { get; set; }
	}

}
