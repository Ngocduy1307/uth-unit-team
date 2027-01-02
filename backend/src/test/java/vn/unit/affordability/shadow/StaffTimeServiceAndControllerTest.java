package vn.unit.affordability.shadow;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.shadow.controller.AdminShadowController;
import vn.unit.affordability.shadow.dto.StaffTimeSummaryResponse;
import vn.unit.affordability.shadow.model.StaffTimeLog;
import vn.unit.affordability.shadow.repository.StaffTimeLogRepository;
import vn.unit.affordability.shadow.service.StaffTimeService;
import vn.unit.affordability.shared.exception.ForbiddenOperationException;
import vn.unit.affordability.shared.exception.GlobalExceptionHandler;

import java.time.OffsetDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class StaffTimeServiceAndControllerTest {

    @Mock
    private StaffTimeLogRepository staffTimeLogRepository;

    private StaffTimeService staffTimeService;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        staffTimeService = new StaffTimeService(staffTimeLogRepository);
        mockMvc = MockMvcBuilders.standaloneSetup(new AdminShadowController(staffTimeService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("KAN-460: Records non-negative duration_ms and aggregates staff_time summary")
    void shouldRecordAndAggregateStaffTime() {
        Dossier dossier = Dossier.builder()
                .id("dos-1")
                .bankCode("VCB")
                .isShadow(true)
                .build();
        OffsetDateTime start = OffsetDateTime.now().minusSeconds(12);
        OffsetDateTime end = OffsetDateTime.now();

        when(staffTimeLogRepository.save(any(StaffTimeLog.class))).thenAnswer(inv -> inv.getArgument(0));
        StaffTimeLog saved = staffTimeService.recordTransition(
                dossier, "maker01", "MAKER", "DRAFT_TO_SUBMIT", start, end);

        assertEquals("dos-1", saved.getDossierId());
        assertEquals(true, saved.getIsShadow());
        assertEquals("DRAFT_TO_SUBMIT", saved.getStage());
        verify(staffTimeLogRepository).save(any(StaffTimeLog.class));

        StaffTimeLog log1 = StaffTimeLog.builder()
                .id("l1").dossierId("dos-1").bankCode("VCB").isShadow(true)
                .actorId("maker01").actorRole("MAKER").stage("DRAFT_TO_SUBMIT")
                .durationMs(5000L).build();
        StaffTimeLog log2 = StaffTimeLog.builder()
                .id("l2").dossierId("dos-1").bankCode("VCB").isShadow(true)
                .actorId("checker01").actorRole("CHECKER").stage("SUBMIT_TO_DECISION")
                .durationMs(3000L).build();

        when(staffTimeLogRepository.findByIsShadowAndBankCodeOrderByCreatedAtDesc(true, "VCB"))
                .thenReturn(List.of(log1, log2));

        StaffTimeSummaryResponse summary = staffTimeService.getStaffTimeSummary(true, "VCB", "VCB", false);
        assertEquals(1L, summary.getTotalDossiersProcessed());
        assertEquals(2L, summary.getTotalLogs());
        assertEquals(8000L, summary.getTotalDurationMs());
        assertEquals(4000.0, summary.getOverallAverageDurationMs());
        assertEquals(2, summary.getBreakdown().size());

        assertThrows(ForbiddenOperationException.class,
                () -> staffTimeService.getStaffTimeSummary(true, "ACB", "VCB", false));
    }

    @Test
    @DisplayName("KAN-460: GET /api/v1/admin/shadow/staff-time requires ADMIN role and returns metrics")
    void shouldEnforceAdminRoleOnStaffTimeEndpoint() throws Exception {
        when(staffTimeLogRepository.findByIsShadowOrderByCreatedAtDesc(true)).thenReturn(List.of());

        mockMvc.perform(get("/api/v1/admin/shadow/staff-time")
                        .param("shadow", "true")
                        .header("X-Actor-Roles", "MAKER"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(get("/api/v1/admin/shadow/staff-time")
                        .param("shadow", "true")
                        .header("X-Actor-Roles", "ADMIN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.shadow").value(true))
                .andExpect(jsonPath("$.data.totalLogs").value(0));
    }
}
