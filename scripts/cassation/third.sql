CREATE TABLE Retrieval(
  Url TEXT PRIMARY KEY, Host TEXT NOT NULL, Status TEXT NOT NULL, Attempts INTEGER NOT NULL,
  Detail TEXT NOT NULL, CachedFile TEXT NOT NULL, CheckedAt INTEGER NOT NULL
);
CREATE TABLE Attempt(Url TEXT NOT NULL REFERENCES Retrieval, AtTime INTEGER NOT NULL, Outcome TEXT NOT NULL);
CREATE TABLE Assessment(
  DocumentId INTEGER PRIMARY KEY REFERENCES DocumentText,
  Trust TEXT NOT NULL CHECK(Trust IN ('official','book','supported','isolated')),
  Content TEXT NOT NULL CHECK(Content IN ('inspected','reasons','summary','extract','index','page')),
  Basis TEXT NOT NULL, SupportingDoc INTEGER REFERENCES DocumentText
);
CREATE TABLE CandidateReview(
  Appeal INTEGER, JudicialYear INTEGER, SessionDay TEXT,
  PrevLead INTEGER NOT NULL, Result TEXT NOT NULL, Explanation TEXT NOT NULL,
  EntryId INTEGER REFERENCES LibraryEntry, SourceCount INTEGER NOT NULL,
  PRIMARY KEY(Appeal,JudicialYear,SessionDay)
);
CREATE TABLE CandidatePublication(
  Appeal INTEGER, JudicialYear INTEGER, SessionDay TEXT,
  Title TEXT NOT NULL, Url TEXT NOT NULL, SourcePage TEXT NOT NULL,
  Problem TEXT NOT NULL, BodyHash TEXT NOT NULL,
  UNIQUE(Appeal,JudicialYear,SessionDay,Url,BodyHash)
);
CREATE TABLE Progress(
  EntryId INTEGER PRIMARY KEY REFERENCES LibraryEntry,
  BestType TEXT NOT NULL, BestTrust TEXT NOT NULL, OfficialIndex INTEGER NOT NULL,
  HasReasons INTEGER NOT NULL, ReviewCount INTEGER NOT NULL, Explanation TEXT NOT NULL
);
CREATE TABLE ImagePage(
  BookId INTEGER NOT NULL REFERENCES SourceBook, PageNo INTEGER NOT NULL,
  ArabicText TEXT NOT NULL, SecondReading TEXT NOT NULL,
  PRIMARY KEY(BookId,PageNo)
);
CREATE INDEX ix_candidate_url ON CandidatePublication(Url);
CREATE INDEX ix_result ON Progress(BestType,BestTrust);
CREATE INDEX ix_attempt ON Attempt(Url);
CREATE TABLE Compilation(Url TEXT PRIMARY KEY,Title TEXT NOT NULL, FileHash TEXT, Extracts INTEGER NOT NULL, Stage TEXT NOT NULL);
CREATE TABLE VisualCheck(
  BookId INTEGER NOT NULL REFERENCES SourceBook, PageNo INTEGER NOT NULL, InitialNumber INTEGER NOT NULL,
  Appeal INTEGER, JudicialYear INTEGER, SessionDay TEXT, PrintPage TEXT, Decision TEXT NOT NULL, EntryId INTEGER REFERENCES LibraryEntry,
  PRIMARY KEY(BookId,PageNo,InitialNumber)
);
CREATE TABLE VolumeSupport(
  DocumentId INTEGER PRIMARY KEY REFERENCES DocumentText,
  ReferenceId INTEGER NOT NULL REFERENCES ReferenceLink,
  OfficeYear INTEGER NOT NULL, PrintPage INTEGER NOT NULL, MatchedLine TEXT NOT NULL
);
CREATE VIEW SupportingReference AS
 SELECT a.DocumentId,coalesce(d.ReferenceId,v.ReferenceId) AS RefId
 FROM Assessment a LEFT JOIN DocumentText d ON d.Id=a.SupportingDoc
 LEFT JOIN VolumeSupport v ON v.DocumentId=a.DocumentId WHERE a.Trust='supported';
