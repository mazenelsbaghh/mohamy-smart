import type { TLegalContractDetails as TSharedContractDetails } from '@mohamy/shared-types';

export * from'@mohamy/shared-types';

// Sections the draft could not complete. Contracts created before this check do not carry the list.
export type TLegalContractDetails = TSharedContractDetails & { incompleteSections?: string[] };

export type TInternalRegulation = {
 id: string;
 title: string;
 regulationNumber?: string | null;
 issuingAuthority?: string | null;
 summary?: string | null;
 content: string;
 isActive: boolean;
 createdAtUtc: string;
 updatedAtUtc?: string | null;
};

export type TInternalRegulationSummary = {
 id: string;
 title: string;
 regulationNumber?: string | null;
 issuingAuthority?: string | null;
 isActive: boolean;
};

export type TCreateInternalRegulationRequest = {
 title: string;
 regulationNumber?: string | null;
 issuingAuthority?: string | null;
 summary?: string | null;
 content: string;
};

export type TCreateInternalRegulationFromOcrRequest = Omit<TCreateInternalRegulationRequest, 'content'> & {
 files: File[];
};

export type TUpdateInternalRegulationRequest = TCreateInternalRegulationRequest & {
 isActive: boolean;
};
