package vn.unit.affordability.shadow.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class StaffTimeSummaryResponse {

    private Boolean shadow;
    private String bankId;
    private long totalDossiersProcessed;
    private long totalLogs;
    private double overallAverageDurationMs;
    private long totalDurationMs;
    private List<StageMetric> breakdown;

    @Getter
    @Setter
    @NoArgsConstructor
    @AllArgsConstructor
    @Builder
    public static class StageMetric {
        private String stage;
        private String actorRole;
        private long logCount;
        private long uniqueDossiers;
        private double averageDurationMs;
        private long totalDurationMs;
    }
}
