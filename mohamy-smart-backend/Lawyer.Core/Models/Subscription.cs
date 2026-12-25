using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Core.Models
{
	public class Subscription : BaseEntity<int>
	{
		[System.ComponentModel.DataAnnotations.MaxLength(12)]
		public string Product { get; set; } = "AI";
		public string Name { get; set; } = string.Empty; // Basic / Pro / Enterprise
		public decimal Price { get; set; }
        public DateOnly? PriceChangeDay { get; set; }
        [System.ComponentModel.DataAnnotations.Schema.Column(TypeName = "decimal(18,2)")]
        public decimal? NextPrice { get; set; }
        [System.ComponentModel.DataAnnotations.Schema.Column(TypeName = "decimal(18,2)")]
        public decimal? NextYearlyPrice { get; set; }

        private static readonly TimeZoneInfo Cairo = TimeZoneInfo.FindSystemTimeZoneById("Africa/Cairo");
        public static DateOnly BillingDay(DateTime utc) =>
            DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), Cairo));

        public decimal? PriceAt(bool annual, DateOnly day) =>
            PriceChangeDay <= day ? (annual ? NextYearlyPrice ?? YearlyPrice : NextPrice ?? Price)
                                  : (annual ? YearlyPrice : Price);

        public void SettlePrice(DateOnly today)
        {
            if (PriceChangeDay is null || PriceChangeDay > today) return;
            Price = NextPrice ?? Price;
            YearlyPrice = NextYearlyPrice ?? YearlyPrice;
            PriceChangeDay = null;
            NextPrice = NextYearlyPrice = null;
        }

		public string Features { get; set; } = string.Empty;
		public int? AiRequestsLimit { get; set; }
		public int DurationDays { get; set; }
		public bool IsPopular { get; set; } = false;
		public bool ShowOnLanding { get; set; } = false;
		public decimal? YearlyPrice { get; set; }
		public int? YearlyDurationDays { get; set; }
		public ICollection<LawyerSubscription> lawyerSubscriptions { get; set; } = new List<LawyerSubscription>();
	}
}
