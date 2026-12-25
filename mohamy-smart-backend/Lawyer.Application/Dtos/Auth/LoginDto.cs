using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Lawyer.Application.Dto.Auth
{
	public class LoginDto
	{
		public string PhoneNumber { get; set; } = string.Empty;	
		public string Password { get; set; } = string.Empty;
	}

	public class TwoFactorCodeDto
	{
		public string Code { get; set; } = string.Empty;
	}

	public class TwoFactorSetupDto
	{
		public bool Enabled { get; set; }
		public string? Secret { get; set; }
		public string? SetupUri { get; set; }
		public List<string> RecoveryCodes { get; set; } = [];
	}

	public class AdminLoginDto
	{
		/// <summary>Error marker telling the login form to ask for the authenticator code.</summary>
		public const string TwoFactorRequired = "TwoFactorRequired";
		public string? TwoFactorCode { get; set; }
		public string Email { get; set; } = string.Empty;
		public string Password { get; set; } = string.Empty;
	}


}
