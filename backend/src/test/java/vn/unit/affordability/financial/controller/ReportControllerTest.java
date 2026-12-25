package vn.unit.affordability.financial.controller;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.financial.dto.ExportedReportResult;
import vn.unit.affordability.financial.service.ReportService;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class ReportControllerTest {

    @Mock
    private ReportService reportService;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(new ReportController(reportService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /cases/{id}/report and /dossiers/{id}/report return file bytes and matching X-Report-SHA256")
    void shouldExportReportWithHeadersAndSha256() throws Exception {
        byte[] jsonBytes = "{\"dossierId\":\"dos-1\"}".getBytes(StandardCharsets.UTF_8);
        String jsonSha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(jsonBytes));

        when(reportService.exportReport("dos-1", "JSON", "OFFICIAL", "checker01", "CHECKER", "VCB"))
                .thenReturn(ExportedReportResult.builder()
                        .content(jsonBytes)
                        .contentType("application/json; charset=UTF-8")
                        .fileName("report_APP-001_v2.json")
                        .sha256(jsonSha)
                        .policyVersionCode("POL-2026-V1")
                        .analysisVersion(2)
                        .build());

        MvcResult result = mockMvc.perform(get("/api/v1/cases/dos-1/report")
                        .param("format", "JSON")
                        .param("mode", "OFFICIAL")
                        .header("X-Actor-Id", "checker01")
                        .header("X-Actor-Roles", "CHECKER")
                        .header("X-Bank-Id", "VCB"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Report-SHA256", jsonSha))
                .andExpect(header().string("X-Policy-Version", "POL-2026-V1"))
                .andExpect(header().string("X-Analysis-Version", "v2"))
                .andReturn();

        String bodySha = HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(result.getResponse().getContentAsByteArray()));
        assertEquals(jsonSha, bodySha);
    }

    @Test
    @DisplayName("Returns 403 for unauthorized role/bank and 400 when OFFICIAL snapshot is missing")
    void shouldEnforceRbacBankIsolationAndOfficialValidation() throws Exception {
        mockMvc.perform(get("/api/v1/dossiers/dos-1/report")
                        .header("X-Actor-Roles", "GUEST"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        when(reportService.exportReport("dos-1", "PDF", "PREVIEW", "maker01", "MAKER", "ACB"))
                .thenThrow(new ForbiddenOperationException("Access denied for another bank"));

        mockMvc.perform(get("/api/v1/dossiers/dos-1/report")
                        .param("format", "PDF")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER")
                        .header("X-Bank-Id", "ACB"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        when(reportService.exportReport("dos-1", "CSV", "OFFICIAL", "maker01", "MAKER", null))
                .thenThrow(new BusinessValidationException("No valid calculation snapshot found"));

        mockMvc.perform(get("/api/v1/cases/dos-1/report")
                        .param("format", "CSV")
                        .param("mode", "OFFICIAL")
                        .header("X-Actor-Id", "maker01")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BUSINESS_VALIDATION_ERROR"));
    }
}
