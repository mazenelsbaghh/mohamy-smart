using System;
using System.Collections.Generic;

namespace Lawyer.Application.Dtos.SmartAnalysis
{
    public class ChatRequestDto
    {
        public string Message { get; set; } = string.Empty;
        public Guid? ConversationId { get; set; }
        public Guid? ContextCaseId { get; set; }
        public List<Guid> InternalRegulationIds { get; set; } = new();
        /// <summary>Earlier messages, oldest first. The server keeps the last 12 and 4000 characters of each.</summary>
        public List<ChatHistoryItemDto>? History { get; set; }
        /// <summary>Asked inside the law library: answer from its texts only.</summary>
        public bool FromLibrary { get; set; }
    }

    public class ChatHistoryItemDto
    {
        /// <summary>"user" or "assistant". Other roles are ignored.</summary>
        public string? Role { get; set; }
        public string? Content { get; set; }
    }

    public class ChatResponseDto
    {
        public Guid ConversationId { get; set; }
        public List<ChatMessageDto> Messages { get; set; } = new();
        public string AvailabilityState { get; set; } = string.Empty;
    }

    public class ChatMessageDto
    {
        public Guid MessageId { get; set; }
        public string Role { get; set; } = string.Empty;
        public string Content { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        /// <summary>Library sources, in the order of the numbers in the text.</summary>
        public Services.Knowledge.AnswerSource[] Sources { get; set; } = [];
        /// <summary>References the library did not supply.</summary>
        public string[] Unverified { get; set; } = [];
    }
}
