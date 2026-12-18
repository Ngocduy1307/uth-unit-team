package vn.unit.affordability.dossier.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.OffsetDateTime;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class DossierDocumentResponse {

    private String id;
    private String dossierId;
    private String documentType;
    private String fileName;
    private String contentType;
    private Long fileSize;
    private String storagePath;
    private String uploadedBy;
    private OffsetDateTime uploadedAt;
    private String evidenceId;
    private String verificationStatus;
    private String ocrStatus;
}
