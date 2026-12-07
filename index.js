require("dotenv").config();
const express = require("express");
const app = express();
const cors = require("cors");
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const port = process.env.PORT;
const URI = process.env.MONGODB_URI;

// middleware
app.use(cors());
app.use(express.json());

const client = new MongoClient(URI, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

async function run() {
  try {
    await client.connect();

    const db = client.db("hireloop");
    const jobCollection = db.collection("jobs");
    const companyCollection = db.collection("companies");
    const usersCollection = db.collection("user");
    const applicationsCollection = db.collection("applications");
    const planCollection = db.collection("plans");
    const subscriptionCollection = db.collection("subscription");
    const sessionCollection = db.collection("session");

    //verify with session token
    const verifyToken = async (req, res, next) => {
      //console.log("headers:", req.headers);
      const authHeader = req.headers?.authorization;

      if (!authHeader) {
        return res.status(401).send({ message: "unauthorized access" });
      }

      const token = authHeader.split(" ")[1];
      if (!token) {
        return res.status(401).send({ message: "unauthorized access" });
      }

      //get user id from session collection
      const query = { token: token };
      const session = await sessionCollection.findOne(query);

      if (!session) {
        return res.status(401).send({ message: "unauthorized access" });
      }

      const userId = session.userId;

      //get user data and saved in the req object
      const userQuery = {
        _id: userId,
      };
      const user = await usersCollection.findOne(userQuery);

      if (!user) {
        return res.status(401).send({ message: "unauthorized access" });
      }

      req.user = user;

      next();
    };

    //if the user is not a seeker then he will get a error
    const verifySeeker = async (req, res, next) => {
      if (req.user?.role !== "seeker") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    //if the user is not a rectuiter then he will get a error
    const verifyRecruiter = async (req, res, next) => {
      if (req.user?.role !== "rectuiter") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    //if the user is not an Admin then he will get a error
    const verifyAdmin = async (req, res, next) => {
      if (req.user?.role !== "admin") {
        return res.status(403).send({ message: "forbidden access" });
      }
      next();
    };

    //get all users data
    // app.get("/api/users", async (req, res) => {
    //   const cursor = usersCollection.find().skip(2);
    //   const result = await cursor.toArray();
    //   res.send(result);
    // });

    // get all jobs
    // app.get("/api/jobs", async (req, res) => {
    //   const query = {};
    //   if (req.query.companyId) {
    //     query.companyId = req.query.companyId;
    //   }
    //   if (req.query.status) {
    //     query.status = req.query.status;
    //   }
    //   const cursor = jobCollection.find(query);
    //   const result = await cursor.toArray();
    //   res.send(result);
    // });

    //get jobs & search,filter, pagination
    app.get("/api/jobs", async (req, res) => {
      try {
        const {
          companyId,
          status,
          search,
          category,
          jobType,
          location,
          workplace,
          salary,
          sort = "newest",
          page = 1,
          limit = 10,
        } = req.query;

        // Build MongoDB Query
        const query = {};

        // Existing filters
        if (companyId) {
          query.companyId = companyId;
        }

        if (status) {
          query.status = status;
        }

        // Search
        if (search?.trim()) {
          const searchRegex = new RegExp(
            search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            "i",
          );

          query.$or = [
            { title: searchRegex },
            { companyName: searchRegex },
            { category: searchRegex },
            { city: searchRegex },
            { location: searchRegex },
            { responsibilities: searchRegex },
            { requirements: searchRegex },
          ];
        }

        // Category filter
        if (category) {
          query.category = category;
        }

        // Job Type filter
        if (jobType) {
          query.jobType = jobType;
        }

        // Location filter
        if (location) {
          query.city = location;
        }

        // Workplace filter
        if (workplace === "remote") {
          query.isRemote = true;
        } else if (workplace === "onsite") {
          query.isRemote = false;
        }

        // Minimum Salary filter
        if (salary && Number.isFinite(Number(salary))) {
          query.salaryMax = {
            $gte: Number(salary),
          };
        }

        // Sorting
        const sortOptions = {
          newest: { createdAt: -1 },
          oldest: { createdAt: 1 },
          "salary-high": { salaryMax: -1 },
          "salary-low": { salaryMax: 1 },
        };

        const sortQuery = sortOptions[sort] || sortOptions.newest;

        // Pagination
        const currentPage = Math.max(1, Number(page) || 1);

        const pageLimit = Math.min(50, Math.max(1, Number(limit) || 10));

        const skip = (currentPage - 1) * pageLimit;

        // Get total matching jobs
        const totalJobs = await jobCollection.countDocuments(query);

        // Get paginated jobs
        const jobs = await jobCollection
          .find(query)
          .sort(sortQuery)
          .skip(skip)
          .limit(pageLimit)
          .toArray();

        // Get filter options
        const filterOptions = await jobCollection
          .aggregate([
            {
              $match: query,
            },
            {
              $group: {
                _id: null,
                categories: { $addToSet: "$category" },
                jobTypes: { $addToSet: "$jobType" },
                locations: { $addToSet: "$city" },
              },
            },
            {
              $project: {
                _id: 0,
                categories: 1,
                jobTypes: 1,
                locations: 1,
              },
            },
          ])
          .toArray();

        res.send({
          success: true,
          jobs,
          filterOptions: {
            categories: (filterOptions[0]?.categories || [])
              .filter(Boolean)
              .sort(),
            jobTypes: (filterOptions[0]?.jobTypes || []).filter(Boolean).sort(),
            locations: (filterOptions[0]?.locations || [])
              .filter(Boolean)
              .sort(),
          },
          pagination: {
            currentPage,
            limit: pageLimit,
            totalJobs,
            totalPages: Math.ceil(totalJobs / pageLimit),
            hasNextPage: currentPage * pageLimit < totalJobs,
            hasPrevPage: currentPage > 1,
          },
        });
      } catch (error) {
        console.error("Get jobs error:", error);

        res.status(500).send({
          success: false,
          message: "Failed to fetch jobs",
        });
      }
    });

    //get single job
    app.get("/api/jobs/:id", async (req, res) => {
      const id = req.params.id;
      const query = {
        _id: new ObjectId(id),
      };
      const result = await jobCollection.findOne(query);
      res.send(result);
    });

    //create new job post
    app.post("/api/jobs", async (req, res) => {
      const job = req.body;
      const newJob = {
        ...job,
        createdAt: new Date(),
      };
      const result = await jobCollection.insertOne(newJob);
      res.send(result);
    });

    //company related API's

    //get all companies data
    app.get("/api/companies", verifyToken, async (req, res) => {
      const cursor = companyCollection.find();
      const result = await cursor.toArray();
      res.send(result);
    });

    //get company profile
    app.get("/api/my/companies", async (req, res) => {
      const query = {};
      if (req.query.recruiterId) {
        query.recruiterId = req.query.recruiterId;
      }
      const result = await companyCollection.findOne(query);
      res.send(result || {});
    });

    //create company profile
    app.post("/api/companies", async (req, res) => {
      const company = req.body;
      const newCompany = {
        ...company,
        createdAt: new Date(),
      };
      const result = await companyCollection.insertOne(newCompany);
      res.send(result);
    });

    //update companies status
    app.patch(
      "/api/companies/:id",
      verifyToken,
      verifyAdmin,
      async (req, res) => {
        const id = req.params.id;
        const updatedCompany = req.body;
        const filter = { _id: new ObjectId(id) };
        const updatedDoc = {
          $set: {
            status: updatedCompany.status,
          },
        };
        const result = await companyCollection.updateOne(filter, updatedDoc);
        res.send(result);
      },
    );

    //application related apis

    //get all applications by user id & job id
    app.get(
      "/api/applications",
      verifyToken,
      verifySeeker,
      async (req, res) => {
        const query = {};
        if (req.query.applicantId) {
          query.applicantId = req.query.applicantId;
        }

        //check whether asking for user info or someone else
        console.log(req.query.applicantId, req.user);
        if (req.user._id.toString() !== req.query.applicantId) {
          return res.status(403).send({ message: "forbidden access" });
        }

        if (req.query.jobId) {
          query.jobId = req.query.jobId;
        }
        const cursor = applicationsCollection.find(query);
        const result = await cursor.toArray();
        res.send(result);
      },
    );

    //create a new application api
    app.post("/api/applications", async (req, res) => {
      const application = req.body;
      const newApplication = {
        ...application,
        createdAt: new Date(),
      };
      const result = await applicationsCollection.insertOne(newApplication);
      res.send(result);
    });

    //plans
    app.get("/api/plans", async (req, res) => {
      const query = {};
      if (req.query.plan_id) {
        query.id = req.query.plan_id;
      }
      const plan = await planCollection.findOne(query);
      res.send(plan);
    });

    //subscription data
    app.post("/api/subscriptions", async (req, res) => {
      const data = req.body;
      const subsInfo = {
        ...data,
        createdAt: new Date(),
      };

      const result = await subscriptionCollection.insertOne(subsInfo);

      //update the user plan information
      const filter = { email: data.email };
      const updateDocument = {
        $set: {
          plan: data.planId,
        },
      };

      const updateResult = await usersCollection.updateOne(
        filter,
        updateDocument,
      );

      res.send(updateResult);
    });

    await client.db("admin").command({ ping: 1 });
    console.log("You successfully connected to MongoDB!");
  } catch (err) {
    console.error("MongoDB connection failed:", err);
  } finally {
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("Hello World!");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
