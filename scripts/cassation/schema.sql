CREATE TABLE LibraryEntry (
 Id INT NOT NULL PRIMARY KEY,
 Appeal INT NOT NULL CHECK (Appeal>0),
 JudicialYear INT NOT NULL CHECK (JudicialYear>0),
 SessionDay DATE NOT NULL,
 Branch NVARCHAR(90) NOT NULL,
 OriginalStatus NVARCHAR(120) NOT NULL,
 OfficialIndex INT NOT NULL CHECK (OfficialIndex IN(0,1)),
 SourceFile NVARCHAR(MAX) NOT NULL,
 UNIQUE(Appeal, JudicialYear, SessionDay)
);
CREATE TABLE SourceBook (
 Id INT NOT NULL PRIMARY KEY, Title NVARCHAR(MAX) NOT NULL,
 SourceUrl NVARCHAR(MAX) NOT NULL, Pages INT NOT NULL CHECK(Pages>0),
 FileHash CHAR(64) NOT NULL UNIQUE, ImportedPages INT NOT NULL CHECK(ImportedPages>=0)
);
CREATE TABLE Publication (
 Id INT NOT NULL PRIMARY KEY,
 Title NVARCHAR(MAX) NOT NULL,
 SourceUrl NVARCHAR(MAX) NOT NULL,
 UrlHash CHAR(64) NOT NULL UNIQUE,
 SourceHost NVARCHAR(240) NOT NULL
);
CREATE TABLE ReferenceLink (
 Id INT NOT NULL PRIMARY KEY,
 EntryId INT NOT NULL REFERENCES LibraryEntry(Id),
 PublicationId INT NOT NULL REFERENCES Publication(Id),
 SourcePage NVARCHAR(240) NOT NULL,
 RuleLabel NVARCHAR(MAX) NOT NULL,
 SourceRole NVARCHAR(90) NOT NULL,
 UNIQUE(EntryId,PublicationId,SourceRole,SourcePage)
);
CREATE TABLE ReviewQueue (
 Id INT NOT NULL PRIMARY KEY,
 Appeal INT, JudicialYear INT, SessionDay NVARCHAR(50),
 Reason NVARCHAR(MAX) NOT NULL, SourceTitle NVARCHAR(MAX) NOT NULL,
 SourceUrl NVARCHAR(MAX) NOT NULL, Origin NVARCHAR(50) NOT NULL,
 Disposition NVARCHAR(40) NOT NULL DEFAULT 'open',
 CHECK (Origin <> '')
);
CREATE TABLE PendingText (
 QueueId INT NOT NULL PRIMARY KEY REFERENCES ReviewQueue(Id),
 Body NVARCHAR(MAX) NOT NULL, BodyHash CHAR(64) NOT NULL
);
CREATE TABLE DocumentText (
 Id INT NOT NULL PRIMARY KEY,
 EntryId INT NOT NULL REFERENCES LibraryEntry(Id),
 ReferenceId INT NOT NULL REFERENCES ReferenceLink(Id),
 Kind NVARCHAR(25) NOT NULL CHECK (Kind IN ('reasons','extract','official_summary','book_page','official_index')),
 Body NVARCHAR(MAX) NOT NULL, BodyHash CHAR(64) NOT NULL,
 Approved INT NOT NULL DEFAULT 0 CHECK (Approved IN(0,1)),
 UNIQUE(EntryId,ReferenceId,Kind,BodyHash)
);
CREATE TABLE LegalPrinciple (
 Id INT NOT NULL PRIMARY KEY,
 DocumentId INT NOT NULL REFERENCES DocumentText(Id),
 Quote NVARCHAR(MAX) NOT NULL, StartOffset INT NOT NULL CHECK (StartOffset>=0),
 EndOffset INT NOT NULL,
 ReviewStatus NVARCHAR(50) NOT NULL,
 CHECK(EndOffset>StartOffset), UNIQUE(DocumentId,StartOffset)
);
CREATE TABLE PrincipleNote (
 PrincipleId INT NOT NULL REFERENCES LegalPrinciple(Id),
 NoteKind NVARCHAR(40) NOT NULL,
 Evidence NVARCHAR(MAX) NOT NULL,
 Label NVARCHAR(140) NOT NULL,
 PRIMARY KEY(PrincipleId,NoteKind,Label)
);
CREATE TABLE Classification (
 DocumentId INT NOT NULL REFERENCES DocumentText(Id),
 Category NVARCHAR(50) NOT NULL, Label NVARCHAR(120) NOT NULL,
 Method NVARCHAR(48) NOT NULL, Score FLOAT,
 PRIMARY KEY(DocumentId, Category, Label, Method)
);
CREATE TABLE StatuteMention (
 DocumentId INT NOT NULL REFERENCES DocumentText(Id),
 SourcePhrase NVARCHAR(350) NOT NULL,
 PRIMARY KEY (DocumentId, SourcePhrase)
);
CREATE TABLE RelatedEntry (
 EntryId INT NOT NULL REFERENCES LibraryEntry(Id),
 OtherId INT NOT NULL REFERENCES LibraryEntry(Id),
 Relation NVARCHAR(50) NOT NULL,
 Similarity FLOAT NOT NULL CHECK(Similarity BETWEEN 0 AND 1),
 CHECK(EntryId<OtherId), PRIMARY KEY(EntryId,OtherId)
);
CREATE TABLE Pilot (
 EntryId INT NOT NULL PRIMARY KEY REFERENCES LibraryEntry(Id),
 DocumentId INT NOT NULL UNIQUE REFERENCES DocumentText(Id),
 Topic NVARCHAR(100) NOT NULL, ExtractiveSummary NVARCHAR(MAX) NOT NULL,
 ReviewStatus NVARCHAR(48) NOT NULL
);
CREATE TABLE AuditEvent (
 Id INT NOT NULL PRIMARY KEY, EntryId INT REFERENCES LibraryEntry(Id),
 RecordedAt NVARCHAR(40) NOT NULL, ActionName NVARCHAR(60) NOT NULL,
 EvidenceHash CHAR(64) NOT NULL, Detail NVARCHAR(MAX) NOT NULL
);
CREATE INDEX ix_text_entry ON DocumentText(EntryId,Kind);
CREATE INDEX ix_tag_topic ON Classification(Label,Method);
CREATE INDEX ix_review_key ON ReviewQueue(Appeal, JudicialYear, SessionDay);
