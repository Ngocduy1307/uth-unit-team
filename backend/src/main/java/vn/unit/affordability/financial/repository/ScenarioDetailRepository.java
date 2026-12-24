package vn.unit.affordability.financial.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.financial.model.ScenarioDetail;

import java.util.List;

@Repository
public interface ScenarioDetailRepository extends JpaRepository<ScenarioDetail, String> {

    List<ScenarioDetail> findByCalculationResultIdOrderByScenarioTypeAsc(String calculationResultId);
}
