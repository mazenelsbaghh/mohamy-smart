namespace Lawyer.Application.Common;

public static class ClientPhoneSearch
{
    private const string Separators = "\t\r\n\u00a0\u202f().-";
    public const string ArabicDigitCharacters = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
    public const string AsciiDigitCharacters = "01234567890123456789";
    public const string OriginalCharacters = ArabicDigitCharacters + Separators;
    public static readonly string SearchCharacters = AsciiDigitCharacters + new string(' ', Separators.Length);

    public static string Compact(string value) => Translate(value, OriginalCharacters, SearchCharacters).Replace(" ", "");

    // SQL Server maps this method to TRANSLATE. Other providers can evaluate the same character mapping in .NET.
    public static string Translate(string value, string originalCharacters, string searchCharacters)
    {
        return new string(value.Select(character =>
        {
            var index = originalCharacters.IndexOf(character);
            return index >= 0 ? searchCharacters[index] : character;
        }).ToArray());
    }
}
