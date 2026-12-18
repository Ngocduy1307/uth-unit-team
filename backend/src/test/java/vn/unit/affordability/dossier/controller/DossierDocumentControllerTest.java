package vn.unit.affordability.dossier.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.dossier.dto.DossierDocumentResponse;
import vn.unit.affordability.dossier.service.DossierDocumentService;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class DossierDocumentControllerTest {

    @Mock
    private DossierDocumentService dossierDocumentService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new DossierDocumentController(dossierDocumentService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("POST /documents returns 201 for MAKER, 403 for CHECKER, and 400 on validation error")
    void shouldUploadDocumentWithRbacAndValidation() throws Exception {
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "payslip.pdf",
                "application/pdf",
                "PDF-BYTES".getBytes()
        );

        DossierDocumentResponse response = DossierDocumentResponse.builder()
                .id("doc-1")
                .dossierId("dos-1")
                .documentType("PAYSLIP")
                .fileName("payslip.pdf")
                .contentType("application/pdf")
                .fileSize(9L)
                .uploadedBy("maker01")
                .evidenceId("ev-1")
                .verificationStatus("RECEIVED")
                .ocrStatus("PENDING")
                .build();

        when(dossierDocumentService.uploadDocument(eq("dos-1"), any(), eq("PAYSLIP"), eq("maker01")))
                .thenReturn(response);

        mockMvc.perform(multipart("/api/v1/dossiers/dos-1/documents")
                        .file(file)
                        .param("documentType", "PAYSLIP")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.id").value("doc-1"))
                .andExpect(jsonPath("$.data.documentType").value("PAYSLIP"))
                .andExpect(jsonPath("$.data.evidenceId").value("ev-1"))
                .andExpect(jsonPath("$.data.verificationStatus").value("RECEIVED"))
                .andExpect(jsonPath("$.data.ocrStatus").value("PENDING"));

        mockMvc.perform(multipart("/api/v1/dossiers/dos-1/documents")
                        .file(file)
                        .param("documentType", "PAYSLIP")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        when(dossierDocumentService.uploadDocument(eq("dos-1"), any(), eq("OTHER"), eq("maker01")))
                .thenThrow(new BusinessValidationException("Unsupported file type"));

        mockMvc.perform(multipart("/api/v1/dossiers/dos-1/documents")
                        .file(file)
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_VALIDATION_ERROR"));
    }

    @Test
    @DisplayName("GET /documents returns 200 OK for CHECKER/MAKER and 404 for missing dossier")
    void shouldListDocumentsAndHandle404() throws Exception {
        when(dossierDocumentService.getDocuments("dos-1")).thenReturn(List.of());
        when(dossierDocumentService.getDocuments("missing"))
                .thenThrow(new ResourceNotFoundException("Dossier not found: missing"));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/documents")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data").isArray());

        mockMvc.perform(get("/api/v1/dossiers/missing/documents")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @DisplayName("DELETE /documents/{docId} returns 200 for MAKER and 403 for CHECKER")
    void shouldDeleteDocumentWithRbac() throws Exception {
        doNothing().when(dossierDocumentService).deleteDocument("dos-1", "doc-1", "maker01");

        mockMvc.perform(delete("/api/v1/dossiers/dos-1/documents/doc-1")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        mockMvc.perform(delete("/api/v1/dossiers/dos-1/documents/doc-1")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }
}
